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
  floor: number;
  active: boolean;
}

export interface RoomWithType extends Room {
  type_name: string;
  capacity: number;
  price_per_night: number;
  description: string;
  amenities: string[];
}

export type BookingStatus = 'pendente' | 'confirmada' | 'checkin' | 'checkout' | 'cancelada';

export interface Booking {
  id: number;
  code: string;
  room_number: string;
  guest_id: number | null;
  guest_name: string;
  checkin_date: string;
  checkout_date: string;
  adults: number;
  children: number;
  status: BookingStatus;
  created_at: string;
}

export interface CreateBookingDTO {
  room_type_id: string;
  guest_name: string;
  guest_email: string;
  checkin_date: string;
  checkout_date: string;
  adults: number;
  children: number;
}

export type PaymentMethod = 'card' | 'pix';
export type PaymentStatus = 'pending' | 'confirmed' | 'failed';

export interface Payment {
  id: number;
  booking_id: number;
  method: PaymentMethod;
  amount: number;
  status: PaymentStatus;
  created_at: string;
}

export interface CreatePaymentDTO {
  booking_id: number;
  method: PaymentMethod;
  amount: number;
}

export type UserRole = 'admin' | 'recepcao' | 'governanca' | 'guest';

export interface User {
  id: number;
  name: string;
  email: string;
  role: UserRole;
  active: boolean;
  last_login: string | null;
}

export interface LoginDTO {
  email: string;
  password: string;
}

export interface RegisterDTO {
  name: string;
  email: string;
  password: string;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

export interface AvailabilityQuery {
  checkin: string;
  checkout: string;
  guests?: number;
}

export interface BookingMapQuery {
  start_date: string;
  end_date: string;
}

export interface BookingEvent {
  type: 'booking.created' | 'booking.checkin' | 'booking.checkout' | 'booking.cancelled';
  booking_id: number;
  booking_code: string;
  room_number: string;
  guest_name: string;
  guest_email?: string;
  checkin_date: string;
  checkout_date: string;
  timestamp: string;
}

export interface PaymentEvent {
  type: 'payment.confirmed' | 'payment.failed';
  payment_id: number;
  booking_id: number;
  booking_code: string;
  amount: number;
  method: PaymentMethod;
  timestamp: string;
}
