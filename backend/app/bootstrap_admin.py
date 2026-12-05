from datetime import datetime, timezone
from getpass import getpass

from email_validator import EmailNotValidError, validate_email
from pymongo.errors import DuplicateKeyError, PyMongoError

from app.database import create_indexes, db, test_connection
from app.services.auth_service import hash_password


def main():
    test_connection()
    create_indexes()
    if db.users.find_one({"role": "admin"}):
        raise SystemExit("An admin account already exists; bootstrap is only for first setup.")

    email_input = input("Admin email: ").strip()
    try:
        email = validate_email(email_input, check_deliverability=False).normalized.lower()
    except EmailNotValidError as exc:
        raise SystemExit(f"Invalid email address: {exc}") from exc
    name = input("Admin name: ").strip()
    if len(name) < 2:
        raise SystemExit("Admin name must contain at least 2 characters.")
    if (
        db.users.find_one({"email": email})
        or db.students.find_one({"email": email})
        or db.teachers.find_one({"email": email})
    ):
        raise SystemExit("That email already belongs to an account or profile.")
    if db.users.find_one({"role": "admin"}):
        raise SystemExit("An admin account already exists; bootstrap is only for first setup.")
    password = getpass("Admin password (minimum 12 characters): ")
    confirmation = getpass("Confirm admin password: ")
    if len(password) < 12:
        raise SystemExit("Admin password must contain at least 12 characters.")
    if password != confirmation:
        raise SystemExit("Passwords do not match.")
    password_hash = hash_password(password)

    lock_id = "initial-admin-bootstrap"
    try:
        db.admin_bootstrap.insert_one({
            "_id": lock_id,
            "started_at": datetime.now(timezone.utc),
        })
    except DuplicateKeyError as exc:
        raise SystemExit("Admin bootstrap is already complete or in progress.") from exc

    try:
        db.users.insert_one({
            "name": name,
            "email": email,
            "password_hash": password_hash,
            "role": "admin",
            "is_active": True,
            "token_version": 0,
            "created_at": datetime.now(timezone.utc),
        })
        db.admin_bootstrap.update_one(
            {"_id": lock_id},
            {"$set": {"completed_at": datetime.now(timezone.utc)}},
        )
    except DuplicateKeyError as exc:
        db.admin_bootstrap.delete_one({"_id": lock_id})
        raise SystemExit("Admin email already exists.") from exc
    except PyMongoError:
        db.admin_bootstrap.delete_one({"_id": lock_id})
        raise
    finally:
        password = ""
        confirmation = ""
    print("Initial admin account created.")


if __name__ == "__main__":
    main()
