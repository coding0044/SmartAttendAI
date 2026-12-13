import axios from "axios";

export const TOKEN_KEY = "smartattend_access_token";
const apiBaseUrl = import.meta.env.VITE_API_BASE_URL?.trim();

const api = axios.create({
  baseURL: apiBaseUrl || (import.meta.env.DEV ? "http://127.0.0.1:8000" : undefined),
  timeout: 15000,
  headers: { "Content-Type": "application/json" },
});

api.interceptors.request.use((config) => {
  if (import.meta.env.PROD && !apiBaseUrl) {
    const error = new Error("VITE_API_BASE_URL is not configured for this deployment.");
    error.code = "API_CONFIG_MISSING";
    throw error;
  }
  const token = sessionStorage.getItem(TOKEN_KEY);
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401 && sessionStorage.getItem(TOKEN_KEY)) {
      sessionStorage.removeItem(TOKEN_KEY);
      window.dispatchEvent(new Event("smartattend:unauthorized"));
    }
    return Promise.reject(error);
  },
);

export function errorMessage(error) {
  if (error.response?.data?.detail) {
    const detail = error.response.data.detail;
    if (Array.isArray(detail)) {
      return detail.map((item) => `${item.loc?.at(-1) || "Field"}: ${item.msg}`).join(", ");
    }
    return String(detail);
  }
  if (error.code === "API_CONFIG_MISSING") return error.message;
  if (error.code === "ECONNABORTED") return "The request timed out. Please try again.";
  if (!error.response) return "Could not reach the backend. Check the API URL and server status.";
  return `Request failed (${error.response.status}). Please try again.`;
}

export const authApi = {
  login: (data) => api.post("/api/auth/login", data),
  me: () => api.get("/api/auth/me"),
  logout: () => api.post("/api/auth/logout"),
};

export const studentsApi = {
  list: (params) => api.get("/api/students/", { params }),
  get: (id) => api.get(`/api/students/${id}`),
  createAccount: (data) => api.post("/api/auth/register", data),
  update: (id, data) => api.put(`/api/students/${id}`, data),
  deactivate: (id) => api.delete(`/api/students/${id}`),
  me: () => api.get("/api/students/me"),
  updateMe: (data) => api.put("/api/students/me", data),
};

export const teachersApi = {
  list: () => api.get("/api/teachers/"),
  get: (id) => api.get(`/api/teachers/${id}`),
  create: (data) => api.post("/api/teachers/", data),
  update: (id, data) => api.put(`/api/teachers/${id}`, data),
  deactivate: (id) => api.delete(`/api/teachers/${id}`),
  me: () => api.get("/api/teachers/me"),
  attendance: (id) => api.get(`/api/teachers/${id}/attendance`),
};

export const coursesApi = {
  list: () => api.get("/api/courses/"),
  get: (id) => api.get(`/api/courses/${id}`),
  create: (data) => api.post("/api/courses/", data),
  update: (id, data) => api.put(`/api/courses/${id}`, data),
  deactivate: (id) => api.delete(`/api/courses/${id}`),
  students: (id) => api.get(`/api/courses/${id}/students`),
  enroll: (courseId, studentId) => api.post(`/api/courses/${courseId}/students/${studentId}`),
  unenroll: (courseId, studentId) => api.delete(`/api/courses/${courseId}/students/${studentId}`),
  enrollSelf: (id) => api.post(`/api/courses/${id}/enroll`),
};

export const attendanceApi = {
  dashboard: () => api.get("/api/users/dashboard"),
  records: (params) => api.get("/api/attendance", { params }),
  myRecords: (params) => api.get("/api/attendance/my", { params }),
  startSession: (data) => api.post("/api/sessions", data),
  closeSession: (id) => api.put(`/api/sessions/${id}/close`),
  mark: (sessionId, data) => api.post("/api/attendance/mark", data, { params: { session_id: sessionId } }),
  update: (id, data) => api.put(`/api/attendance/${id}`, data),
  delete: (id) => api.delete(`/api/attendance/${id}`),
  summary: (courseId) => api.get(`/api/attendance/course/${courseId}/summary`),
};

export const qrApi = {
  generate: (sessionId) => api.post(`/api/qr/session/${sessionId}/generate`),
  scan: (token) => api.post("/api/qr/scan", { token }),
};

export const faceApi = {
  status: () => api.get("/api/face/status"),
  enroll: (data, onUploadProgress) => api.post("/api/face/enroll", data, {
    timeout: 60000,
    onUploadProgress,
  }),
  withdraw: () => api.delete("/api/face/enroll"),
  recognize: (data) => api.post("/api/face/recognize", data, { timeout: 60000 }),
};

export const usersApi = {
  me: () => api.get("/api/users/me"),
  list: () => api.get("/api/users/"),
  status: (id, is_active) => api.patch(`/api/users/${id}/status`, { is_active }),
  role: (id, role) => api.patch(`/api/users/${id}/role`, { role }),
};

export default api;
