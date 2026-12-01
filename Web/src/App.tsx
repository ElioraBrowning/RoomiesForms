import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import Layout from './components/Layout';
import Login from './pages/Login';
import AuthCallback from './pages/AuthCallback';
import Dashboard from './pages/Dashboard';
import FormBuilder from './pages/FormBuilder';
import FormView from './pages/FormView';
import SubmissionReview from './pages/SubmissionReview';
import Profile from './pages/Profile';
import Assignments from './pages/Assignments.tsx';
import SurveyResults from './pages/SurveyResults';
import EmployerReview from './pages/EmployerReview';
import Analytics from './pages/Analytics';

import {
  canAccessAnalytics,
  canAccessExitSurvey,
  hasReviewerRole,
  isAnalyticsOnly,
  isExitSurveyOnly,
} from './utils/roles';

const ReviewerRoute = ({ children }: { children: React.ReactNode }) => {
  const { user } = useAuth();
  if (isExitSurveyOnly(user?.roles)) {
    return <Navigate to="/exit-survey-results" replace />;
  }
  if (isAnalyticsOnly(user?.roles)) {
    return <Navigate to="/analytics" replace />;
  }
  if (!hasReviewerRole(user?.roles)) {
    return <Navigate to="/dashboard" replace />;
  }
  return <>{children}</>;
};

const ExitSurveyRoute = ({ children }: { children: React.ReactNode }) => {
  const { user } = useAuth();
  if (!canAccessExitSurvey(user)) {
    if (isAnalyticsOnly(user?.roles)) {
      return <Navigate to="/analytics" replace />;
    }
    return <Navigate to="/dashboard" replace />;
  }
  return <>{children}</>;
};

const AnalyticsRoute = ({ children }: { children: React.ReactNode }) => {
  const { user } = useAuth();
  if (!canAccessAnalytics(user)) {
    return <Navigate to="/dashboard" replace />;
  }
  return <>{children}</>;
};

const HomeRedirect = () => {
  const { user } = useAuth();
  if (isExitSurveyOnly(user?.roles)) {
    return <Navigate to="/exit-survey-results" replace />;
  }
  if (isAnalyticsOnly(user?.roles)) {
    return <Navigate to="/analytics" replace />;
  }
  return <Navigate to="/dashboard" replace />;
};

const DashboardGate = () => {
  const { user } = useAuth();
  if (isExitSurveyOnly(user?.roles)) {
    return <Navigate to="/exit-survey-results" replace />;
  }
  if (isAnalyticsOnly(user?.roles)) {
    return <Navigate to="/analytics" replace />;
  }
  return <Dashboard />;
};

function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/auth/callback" element={<AuthCallback />} />
          {/* Employers open this from a link; they don't have accounts. */}
          <Route path="/employer/:token" element={<EmployerReview />} />
          <Route path="/" element={<Layout />}>
            <Route index element={<HomeRedirect />} />
            <Route path="dashboard" element={<DashboardGate />} />
            <Route path="profile" element={<Profile />} />
            <Route path="exit-survey-results" element={<ExitSurveyRoute><SurveyResults /></ExitSurveyRoute>} />
            <Route path="analytics" element={<AnalyticsRoute><Analytics /></AnalyticsRoute>} />
            <Route path="assignments" element={<ReviewerRoute><Assignments /></ReviewerRoute>} />
            <Route path="forms/builder" element={<ReviewerRoute><FormBuilder /></ReviewerRoute>} />
            <Route path="forms/:formId/results" element={<ExitSurveyRoute><SurveyResults /></ExitSurveyRoute>} />
            <Route path="forms/:formId" element={<FormView />} />
            <Route path="submissions/:id" element={<SubmissionReview />} />
          </Route>
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;