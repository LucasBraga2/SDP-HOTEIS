import { PaymentEvent, BookingEvent } from '@shared/types';

// Mock pg Pool
const mockQuery = jest.fn();
jest.mock('pg', () => ({
  Pool: jest.fn().mockImplementation(() => ({
    query: mockQuery,
    on: jest.fn(),
    end: jest.fn(),
  })),
}));

// Mock logger
const mockLoggerInfo = jest.fn();
const mockLoggerWarn = jest.fn();
const mockLoggerError = jest.fn();
jest.mock('../logger', () => ({
  logger: {
    info: mockLoggerInfo,
    warn: mockLoggerWarn,
    error: mockLoggerError,
    debug: jest.fn(),
  },
}));

// Mock metrics
jest.mock('../metrics', () => ({
  eventsProcessedTotal: {
    inc: jest.fn(),
  },
}));

import { handlePaymentConfirmed, handlePaymentFailed } from '../handlers/payment.handler';
import { handleBookingCreated, handleBookingCheckin, handleBookingCheckout } from '../handlers/booking.handler';

describe('Payment Handlers', () => {
  const paymentConfirmedEvent: PaymentEvent = {
    type: 'payment.confirmed',
    payment_id: 1,
    booking_id: 42,
    booking_code: 'SA20240101001',
    amount: 500.0,
    method: 'card',
    timestamp: new Date().toISOString(),
  };

  const paymentFailedEvent: PaymentEvent = {
    type: 'payment.failed',
    payment_id: 2,
    booking_id: 43,
    booking_code: 'SA20240101002',
    amount: 300.0,
    method: 'pix',
    timestamp: new Date().toISOString(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockQuery.mockResolvedValue({ rows: [], rowCount: 1 });
  });

  describe('handlePaymentConfirmed', () => {
    it('should update booking status to confirmada', async () => {
      await handlePaymentConfirmed(paymentConfirmedEvent);

      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining("SET status = 'confirmada'"),
        [paymentConfirmedEvent.booking_id],
      );
    });

    it('should insert notification log', async () => {
      await handlePaymentConfirmed(paymentConfirmedEvent);

      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO notifications'),
        [
          paymentConfirmedEvent.booking_id,
          paymentConfirmedEvent.type,
          JSON.stringify(paymentConfirmedEvent),
        ],
      );
    });

    it('should log booking confirmation', async () => {
      await handlePaymentConfirmed(paymentConfirmedEvent);

      expect(mockLoggerInfo).toHaveBeenCalledWith(
        expect.stringContaining(`Booking ${paymentConfirmedEvent.booking_code} confirmed after payment`),
        expect.objectContaining({
          booking_id: paymentConfirmedEvent.booking_id,
          booking_code: paymentConfirmedEvent.booking_code,
        }),
      );
    });
  });

  describe('handlePaymentFailed', () => {
    it('should log warning for failed payment', async () => {
      await handlePaymentFailed(paymentFailedEvent);

      expect(mockLoggerWarn).toHaveBeenCalledWith(
        expect.stringContaining(`Payment failed for booking ${paymentFailedEvent.booking_code}`),
        expect.objectContaining({
          booking_id: paymentFailedEvent.booking_id,
          booking_code: paymentFailedEvent.booking_code,
        }),
      );
    });

    it('should insert notification log for failed payment', async () => {
      await handlePaymentFailed(paymentFailedEvent);

      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO notifications'),
        [
          paymentFailedEvent.booking_id,
          paymentFailedEvent.type,
          JSON.stringify(paymentFailedEvent),
        ],
      );
    });
  });
});

describe('Booking Handlers', () => {
  const bookingCreatedEvent: BookingEvent = {
    type: 'booking.created',
    booking_id: 10,
    booking_code: 'SA20240101010',
    room_number: '101',
    guest_name: 'John Doe',
    guest_email: 'john@example.com',
    checkin_date: '2024-01-15',
    checkout_date: '2024-01-20',
    timestamp: new Date().toISOString(),
  };

  const bookingCheckinEvent: BookingEvent = {
    type: 'booking.checkin',
    booking_id: 10,
    booking_code: 'SA20240101010',
    room_number: '101',
    guest_name: 'John Doe',
    checkin_date: '2024-01-15',
    checkout_date: '2024-01-20',
    timestamp: new Date().toISOString(),
  };

  const bookingCheckoutEvent: BookingEvent = {
    type: 'booking.checkout',
    booking_id: 10,
    booking_code: 'SA20240101010',
    room_number: '101',
    guest_name: 'John Doe',
    checkin_date: '2024-01-15',
    checkout_date: '2024-01-20',
    timestamp: new Date().toISOString(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockQuery.mockResolvedValue({ rows: [], rowCount: 1 });
  });

  describe('handleBookingCreated', () => {
    it('should insert notification for new booking', async () => {
      await handleBookingCreated(bookingCreatedEvent);

      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO notifications'),
        [
          bookingCreatedEvent.booking_id,
          bookingCreatedEvent.type,
          JSON.stringify(bookingCreatedEvent),
        ],
      );
    });

    it('should log new booking creation', async () => {
      await handleBookingCreated(bookingCreatedEvent);

      expect(mockLoggerInfo).toHaveBeenCalledWith(
        expect.stringContaining(`New booking ${bookingCreatedEvent.booking_code} created for room ${bookingCreatedEvent.room_number}`),
        expect.objectContaining({
          booking_id: bookingCreatedEvent.booking_id,
          room_number: bookingCreatedEvent.room_number,
        }),
      );
    });
  });

  describe('handleBookingCheckin', () => {
    it('should insert notification for check-in', async () => {
      await handleBookingCheckin(bookingCheckinEvent);

      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO notifications'),
        [
          bookingCheckinEvent.booking_id,
          bookingCheckinEvent.type,
          JSON.stringify(bookingCheckinEvent),
        ],
      );
    });

    it('should log guest check-in', async () => {
      await handleBookingCheckin(bookingCheckinEvent);

      expect(mockLoggerInfo).toHaveBeenCalledWith(
        expect.stringContaining(`Guest checked in - booking ${bookingCheckinEvent.booking_code}`),
        expect.any(Object),
      );
    });
  });

  describe('handleBookingCheckout', () => {
    it('should insert notification for check-out', async () => {
      await handleBookingCheckout(bookingCheckoutEvent);

      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO notifications'),
        [
          bookingCheckoutEvent.booking_id,
          bookingCheckoutEvent.type,
          JSON.stringify(bookingCheckoutEvent),
        ],
      );
    });

    it('should log guest check-out', async () => {
      await handleBookingCheckout(bookingCheckoutEvent);

      expect(mockLoggerInfo).toHaveBeenCalledWith(
        expect.stringContaining(`Guest checked out - booking ${bookingCheckoutEvent.booking_code}`),
        expect.any(Object),
      );
    });
  });
});
