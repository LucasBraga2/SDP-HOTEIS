import { Routes, Route, Navigate } from 'react-router-dom';
import Home from './pages/Home';
import Rooms from './pages/Rooms';
import GuestForm from './pages/GuestForm';
import Payment from './pages/Payment';
import Confirmation from './pages/Confirmation';
import Login from './pages/admin/Login';
import ReservationMap from './pages/admin/ReservationMap';
import RoomsConfig from './pages/admin/RoomsConfig';
import Users from './pages/admin/Users';
import ProtectedRoute from './components/ProtectedRoute';

function App() {
  return (
    <Routes>
      {/* Public booking flow */}
      <Route path="/" element={<Home />} />
      <Route path="/rooms" element={<Rooms />} />
      <Route path="/guest" element={<GuestForm />} />
      <Route path="/payment" element={<Payment />} />
      <Route path="/confirmed/:id" element={<Confirmation />} />

      {/* Admin */}
      <Route path="/admin/login" element={<Login />} />
      <Route path="/admin/map" element={<ProtectedRoute><ReservationMap /></ProtectedRoute>} />
      <Route path="/admin/rooms" element={<ProtectedRoute><RoomsConfig /></ProtectedRoute>} />
      <Route path="/admin/users" element={<ProtectedRoute><Users /></ProtectedRoute>} />
      <Route path="/admin" element={<Navigate to="/admin/map" replace />} />

      {/* Fallback */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default App;
