import { useEffect, useState, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Result,
  Descriptions,
  Button,
  Tag,
  Spin,
  Typography,
  Card,
  Space,
} from 'antd';
import {
  PrinterOutlined,
  HomeOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  SyncOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import 'dayjs/locale/pt-br';
import { getBooking, getPaymentStatus } from '../services/api';
import type { Booking, BookingStatus, Payment } from '../types';

dayjs.locale('pt-br');

const { Text } = Typography;

function formatCurrency(value: number): string {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

const statusConfig: Record<
  BookingStatus,
  { color: string; label: string; icon: React.ReactNode }
> = {
  pendente: {
    color: 'orange',
    label: 'Pendente',
    icon: <ClockCircleOutlined />,
  },
  confirmada: {
    color: 'green',
    label: 'Confirmada',
    icon: <CheckCircleOutlined />,
  },
  checkin: { color: 'blue', label: 'Check-in', icon: <CheckCircleOutlined /> },
  checkout: {
    color: 'default',
    label: 'Check-out',
    icon: <CheckCircleOutlined />,
  },
  cancelada: { color: 'red', label: 'Cancelada', icon: <ClockCircleOutlined /> },
};

export default function Confirmation() {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const bookingId = Number(id);

  const [booking, setBooking] = useState<Booking | null>(null);
  const [payment, setPayment] = useState<Payment | null>(null);
  const [loading, setLoading] = useState(true);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (!bookingId) return;

    const fetchData = async () => {
      try {
        const [bookingRes, paymentRes] = await Promise.all([
          getBooking(bookingId),
          getPaymentStatus(bookingId),
        ]);
        setBooking(bookingRes.data);
        if (paymentRes.data.length > 0) {
          setPayment(paymentRes.data[0]);
        }
      } catch {
        // silent
      } finally {
        setLoading(false);
      }
    };

    fetchData();

    // Poll for status updates
    pollRef.current = setInterval(async () => {
      try {
        const res = await getBooking(bookingId);
        setBooking(res.data);
        // Stop polling once confirmed
        if (res.data.status === 'confirmada' && pollRef.current) {
          clearInterval(pollRef.current);
          pollRef.current = null;
        }
      } catch {
        // silent
      }
    }, 5000);

    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [bookingId]);

  const handlePrint = () => {
    window.print();
  };

  if (loading) {
    return (
      <div style={{ textAlign: 'center', padding: 120 }}>
        <Spin size="large" />
        <Text style={{ display: 'block', marginTop: 16 }}>
          Carregando confirmação...
        </Text>
      </div>
    );
  }

  if (!booking) {
    return (
      <Result
        status="error"
        title="Reserva não encontrada"
        extra={
          <Button type="primary" onClick={() => navigate('/')}>
            Voltar ao início
          </Button>
        }
      />
    );
  }

  const statusInfo = statusConfig[booking.status] || statusConfig.pendente;
  const totalNights = dayjs(booking.checkout_date).diff(
    dayjs(booking.checkin_date),
    'day'
  );
  const totalAmount = payment
    ? payment.amount
    : (booking.price_per_night || 0) * totalNights;

  return (
    <div style={{ padding: 24, maxWidth: 800, margin: '0 auto' }}>
      <Result
        status="success"
        title="Reserva confirmada!"
        subTitle={
          <>
            Código da reserva:{' '}
            <Text strong copyable style={{ fontSize: 20 }}>
              {booking.code}
            </Text>
          </>
        }
      />

      <Card style={{ borderRadius: 8, marginBottom: 24 }}>
        <Descriptions
          title="Detalhes da reserva"
          column={{ xs: 1, sm: 2 }}
          bordered
          size="small"
        >
          <Descriptions.Item label="Código">{booking.code}</Descriptions.Item>
          <Descriptions.Item label="Status">
            <Tag color={statusInfo.color} icon={statusInfo.icon}>
              {statusInfo.label}
            </Tag>
            {booking.status === 'pendente' && (
              <Tag icon={<SyncOutlined spin />} color="processing" style={{ marginLeft: 4 }}>
                Aguardando confirmação
              </Tag>
            )}
          </Descriptions.Item>
          <Descriptions.Item label="Hóspede">
            {booking.guest_name}
          </Descriptions.Item>
          <Descriptions.Item label="Tipo de quarto">
            {booking.type_name || '—'}
          </Descriptions.Item>
          <Descriptions.Item label="Check-in">
            {dayjs(booking.checkin_date).format('DD/MM/YYYY')}
          </Descriptions.Item>
          <Descriptions.Item label="Check-out">
            {dayjs(booking.checkout_date).format('DD/MM/YYYY')}
          </Descriptions.Item>
          <Descriptions.Item label="Hóspedes">
            {booking.adults} {booking.adults === 1 ? 'adulto' : 'adultos'}
            {booking.children > 0
              ? `, ${booking.children} ${
                  booking.children === 1 ? 'criança' : 'crianças'
                }`
              : ''}
          </Descriptions.Item>
          <Descriptions.Item label="Noites">{totalNights}</Descriptions.Item>
          {payment && (
            <>
              <Descriptions.Item label="Pagamento">
                {payment.method === 'card' ? 'Cartão de crédito' : 'Pix'}
              </Descriptions.Item>
              <Descriptions.Item label="Valor pago">
                <Text strong style={{ color: '#1677ff' }}>
                  {formatCurrency(totalAmount)}
                </Text>
              </Descriptions.Item>
            </>
          )}
          {!payment && booking.price_per_night && (
            <Descriptions.Item label="Valor total">
              <Text strong style={{ color: '#1677ff' }}>
                {formatCurrency(totalAmount)}
              </Text>
            </Descriptions.Item>
          )}
        </Descriptions>
      </Card>

      <Space size={12} style={{ display: 'flex', justifyContent: 'center' }}>
        <Button
          icon={<PrinterOutlined />}
          size="large"
          onClick={handlePrint}
        >
          Imprimir comprovante
        </Button>
        <Button
          type="primary"
          icon={<HomeOutlined />}
          size="large"
          onClick={() => navigate('/')}
        >
          Nova reserva
        </Button>
      </Space>
    </div>
  );
}
