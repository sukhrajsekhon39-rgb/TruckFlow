import React, { lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import Layout from './components/Layout';
import ProtectedRoute, { GuestRoute } from './components/ProtectedRoute';
import { AuthProvider } from './auth/AuthContext';
import ScrollToTop from './components/ScrollToTop';
const Login = lazy(() => import('./pages/Login'));
const Signup = lazy(() => import('./pages/Signup'));
const ForgotPassword = lazy(() => import('./pages/ForgotPassword'));
const ResetPassword = lazy(() => import('./pages/ResetPassword'));
const Join = lazy(() => import('./pages/Join'));
const VerifyEmail = lazy(() => import('./pages/VerifyEmail'));
const Terms = lazy(() => import('./pages/Legal').then(m => ({ default: m.Terms })));
const Privacy = lazy(() => import('./pages/Legal').then(m => ({ default: m.Privacy })));
const NotFound = lazy(() => import('./pages/NotFound'));
const Landing = lazy(() => import('./pages/Landing'));
import Dashboard from './pages/Dashboard';
const Loads = lazy(() => import('./pages/Loads'));
const Calendar = lazy(() => import('./pages/Calendar'));
const LoadDetail = lazy(() => import('./pages/LoadDetail'));
const Drivers = lazy(() => import('./pages/Drivers'));
const DriverDetail = lazy(() => import('./pages/Drivers').then(m => ({ default: m.DriverDetail })));
const Trucks = lazy(() => import('./pages/Trucks'));
const TruckDetail = lazy(() => import('./pages/Trucks').then(m => ({ default: m.TruckDetail })));
const Trailers = lazy(() => import('./pages/Trailers'));
const TrailerDetail = lazy(() => import('./pages/Trailers').then(m => ({ default: m.TrailerDetail })));
const Brokers = lazy(() => import('./pages/Brokers'));
const BrokerDetail = lazy(() => import('./pages/Brokers').then(m => ({ default: m.BrokerDetail })));
const Analytics = lazy(() => import('./pages/Analytics'));
const Settings = lazy(() => import('./pages/Settings'));

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
      <ScrollToTop />
      <Toaster
        position="top-right"
        toastOptions={{
          style: {
            background: 'var(--bg-card)',
            color: 'var(--text-primary)',
            border: '1px solid var(--border-light)',
            borderRadius: '14px',
            fontSize: '13.5px',
            padding: '12px 16px',
            boxShadow: 'var(--shadow-lg)',
          },
          success: { iconTheme: { primary: '#93C9A3', secondary: '#0A0A0B' } },
          error:   { iconTheme: { primary: '#E99595', secondary: '#0A0A0B' } },
        }}
      />
      <Suspense fallback={<div className="page-loader is-delayed" style={{ minHeight: '100vh' }}><div className="spinner" /></div>}>
      <Routes>
        {/* Public */}
        <Route path="/" element={<Landing />} />
        <Route path="/login" element={<GuestRoute><Login /></GuestRoute>} />
        <Route path="/signup" element={<GuestRoute><Signup /></GuestRoute>} />
        <Route path="/forgot-password" element={<GuestRoute><ForgotPassword /></GuestRoute>} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/join" element={<Join />} />
        <Route path="/verify-email" element={<VerifyEmail />} />
        <Route path="/terms" element={<Terms />} />
        <Route path="/privacy" element={<Privacy />} />

        {/* Signed-in app: every page only shows the signed-in company's data */}
        <Route element={
          <ProtectedRoute>
            <Layout />
          </ProtectedRoute>
        }>
          <Route path="dashboard"  element={<Dashboard />} />
          <Route path="loads"      element={<Loads />} />
          <Route path="loads/:id"  element={<LoadDetail />} />
          <Route path="calendar"   element={<Calendar />} />
          <Route path="drivers"    element={<Drivers />} />
          <Route path="drivers/:id" element={<DriverDetail />} />
          <Route path="trucks"     element={<Trucks />} />
          <Route path="trucks/:id" element={<TruckDetail />} />
          <Route path="trailers"   element={<Trailers />} />
          <Route path="trailers/:id" element={<TrailerDetail />} />
          <Route path="brokers"    element={<Brokers />} />
          <Route path="brokers/:id" element={<BrokerDetail />} />
          <Route path="analytics"  element={<Analytics />} />
          <Route path="settings"   element={<Settings />} />
        </Route>

        <Route path="*" element={<NotFound />} />
      </Routes>
      </Suspense>
      </AuthProvider>
    </BrowserRouter>
  );
}