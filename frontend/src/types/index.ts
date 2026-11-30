export interface RoomType {
  id: string;
  name: string;
  capacity: number;
  price_per_night: number;
  description: string;
  amenities: string[];
}

export interface Room {
  number: string;
  type_id: string;
  type_name: string;
  floor: number;
  active: boolean;
  capacity: number;
  price_per_night: number;
}

export interface AvailabilityResult {
  type_id: string;
  type_name: string;
  capacity: number;
  price_per_night: number;
  description: string;
  amenities: string[];
  available_rooms: number;
}

export type BookingStatus = 'pendente' | 'confirmada' | 'checkin' | 'checkout' | 'cancelada';

export interface Booking {
  id: number;
  code: string;
  room_number: string;
  guest_name: string;
  guest_email?: string;
  checkin_date: string;
  checkout_date: string;
  adults: number;
  children: number;
  status: BookingStatus;
  created_at: string;
  type_name?: string;
  price_per_night?: number;
}

export interface CreateBookingPayload {
  room_type_id: string;
  guest_name: string;
  guest_email: string;
  checkin_date: string;
  checkout_date: string;
  adults: number;
  children: number;
}

export interface Payment {
  id: number;
  booking_id: number;
  method: 'card' | 'pix';
  amount: number;
  status: 'pending' | 'confirmed' | 'failed';
}

export interface User {
  id: number;
  name: string;
  email: string;
  role: string;
  active: boolean;
  last_login: string | null;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  user: User;
}

export interface MapRow {
  room_number: string;
  type_name: string;
  bookings: Booking[];
}
