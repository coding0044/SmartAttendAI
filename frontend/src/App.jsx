import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import AppLayout from "./layouts/AppLayout";
import ProtectedRoute from "./components/ProtectedRoute";
import { useAuth, roleHome } from "./context/AuthContext";
import { Loading } from "./components/ui";

const LoginPage = lazy(() => import("./pages/LoginPage"));
const RegisterPage = lazy(() => import("./pages/RegisterPage"));
const DashboardPage = lazy(() => import("./pages/DashboardPage"));
const PeoplePage = lazy(() => import("./pages/PeoplePage"));
const PersonFormPage = lazy(() => import("./pages/PersonFormPage"));
const CoursesPage = lazy(() => import("./pages/CoursesPage"));
const AttendancePage = lazy(() => import("./pages/AttendancePage"));
const AnalyticsPage = lazy(() => import("./pages/AnalyticsPage"));
const QRPage = lazy(() => import("./pages/QRPage"));
const FacePage = lazy(() => import("./pages/FacePage"));
const ProfilePage = lazy(() => import("./pages/ProfilePage"));
const UsersPage = lazy(() => import("./pages/UsersPage"));

function HomeRedirect() {
  const { user, ready } = useAuth();
  if (!ready) return <Loading label="Preparing your secure workspace…" fullScreen />;
  return <Navigate to={roleHome(user?.role)} replace />;
}

function RoleRoutes({ role }) {
  const prefix = `/${role}`;
  return <Route path={prefix} element={<ProtectedRoute roles={[role]} />}>
    <Route element={<AppLayout />}>
      <Route index element={<Navigate to="dashboard" replace />} />
      <Route path="dashboard" element={<DashboardPage />} />
      <Route path="courses" element={<CoursesPage />} />
      <Route path="attendance" element={<AttendancePage />} />
      <Route path="qr" element={<QRPage />} />
      <Route path="face" element={<FacePage />} />
      <Route path="profile" element={<ProfilePage />} />
      {role !== "student" && <Route path="analytics" element={<AnalyticsPage />} />}
      {role === "admin" && <>
        <Route path="students" element={<PeoplePage kind="students" />} />
        <Route path="students/new" element={<PersonFormPage kind="students" />} />
        <Route path="students/:id/edit" element={<PersonFormPage kind="students" />} />
        <Route path="teachers" element={<PeoplePage kind="teachers" />} />
        <Route path="teachers/new" element={<PersonFormPage kind="teachers" />} />
        <Route path="teachers/:id/edit" element={<PersonFormPage kind="teachers" />} />
        <Route path="users" element={<UsersPage />} />
      </>}
    </Route>
  </Route>;
}

export default function App() {
  return <Suspense fallback={<Loading label="Loading SmartAttend…" fullScreen />}>
    <Routes>
      <Route path="/" element={<HomeRedirect />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      {RoleRoutes({ role: "admin" })}
      {RoleRoutes({ role: "teacher" })}
      {RoleRoutes({ role: "student" })}
      <Route path="*" element={<HomeRedirect />} />
    </Routes>
  </Suspense>;
}
