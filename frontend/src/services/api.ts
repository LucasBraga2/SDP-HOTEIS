import axios from 'axios';
import type {
  AvailabilityResult,
  Booking,
  CreateBookingPayload,
  Payment,
  Room,
  RoomType,
  AuthTokens,
  User,
  MapRow,
} from '../types';

const API = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '/api',
  headers: { 'Content-Type': 'application/json' },
});

API.interceptors.request.use((config) => {
  const token = localStorage.getItem('accessToken');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

API.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err.response?.status === 401) {
      localStorage.removeItem('accessToken');
      localStorage.removeItem('refreshToken');
    }
    return Promise.reject(err);
  }
);

// Auth
export const login = (email: string, password: string) =>
  API.post<AuthTokens>('/auth/login', { email, password });

export const register = (name: string, email: string, password: string) =>
  API.post<AuthTokens>('/auth/register', { name, email, password });

// Hotels
export const getRooms = () => API.get<Room[]>('/hotels/rooms');
export const getRoomTypes = () => API.get<RoomType[]>('/hotels/types');
export const createRoom = (data: { number: string; type_id: string; floor: number }) =>
  API.post('/hotels/rooms', data);
export const updateRoom = (num: string, active: boolean) =>
  API.patch(`/hotels/rooms/${num}`, { active });
export const deleteRoom = (num: string) => API.delete(`/hotels/rooms/${num}`);
export const updateRoomType = (id: string, data: Partial<RoomType>) =>
  API.patch(`/hotels/types/${id}`, data);

// Bookings
export const getAvailability = (checkin: string, checkout: string, guests: number) =>
  API.get<AvailabilityResult[]>('/bookings/availability', {
    params: { checkin, checkout, guests },
  });

export const createBooking = (data: CreateBookingPayload) =>
  API.post<Booking>('/bookings', data);

export const getBooking = (id: number) => API.get<Booking>(`/bookings/${id}`);

export const getBookingMap = (start_date: string, end_date: string) =>
  API.get<MapRow[]>('/bookings/map', { params: { start_date, end_date } });

export const checkinBooking = (id: number) => API.patch(`/bookings/${id}/checkin`);
export const checkoutBooking = (id: number) => API.patch(`/bookings/${id}/checkout`);

// Payments
export const processPayment = (booking_id: number, method: 'card' | 'pix', amount: number) =>
  API.post<Payment & { booking_code: string }>('/payments', { booking_id, method, amount });

export const getPaymentStatus = (bookingId: number) =>
  API.get<Payment[]>(`/payments/${bookingId}`);

// Users (admin)
export const getUsers = () => API.get<User[]>('/auth/users');
export const createUser = (data: { name: string; email: string; role: string }) =>
  API.post('/auth/users', data);
export const updateUser = (id: number, data: Partial<User>) =>
  API.patch(`/auth/users/${id}`, data);

export default API;
