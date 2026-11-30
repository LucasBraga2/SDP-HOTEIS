import { useEffect, useState, useCallback } from 'react';
import { Button, Modal, Descriptions, Tag, Typography, Space, message } from 'antd';
import { LeftOutlined, RightOutlined } from '@ant-design/icons';
import dayjs, { Dayjs } from 'dayjs';
import 'dayjs/locale/pt-br';
import AdminLayout from '../../components/AdminLayout';
import { getBookingMap, getRooms, checkinBooking, checkoutBooking } from '../../services/api';
import type { MapRow, Booking, BookingStatus } from '../../types';

dayjs.locale('pt-br');

const { Title, Text } = Typography;

const DAYS_WINDOW = 14;

const statusConfig: Record<string, { color: string; bg: string; border: string; label: string }> = {
  confirmada: { color: '#1677ff', bg: '#e6f4ff', border: '#91caff', label: 'Confirmada' },
  checkin: { color: '#52c41a', bg: '#f6ffed', border: '#b7eb8f', label: 'Hospedado' },
  hospedado: { color: '#52c41a', bg: '#f6ffed', border: '#b7eb8f', label: 'Hospedado' },
  pendente: { color: '#fa8c16', bg: '#fff7e6', border: '#ffd591', label: 'Pendente' },
  checkout: { color: '#8c8c8c', bg: '#f5f5f5', border: '#d9d9d9', label: 'Check-out' },
  cancelada: { color: '#ff4d4f', bg: '#fff2f0', border: '#ffccc7', label: 'Cancelada' },
};

const weekdayNames = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'];

function getStatusTag(status: BookingStatus) {
  const cfg = statusConfig[status] || statusConfig.pendente;
  return <Tag color={cfg.color}>{cfg.label}</Tag>;
}

export default function ReservationMap() {
  const [startDate, setStartDate] = useState<Dayjs>(() => dayjs().startOf('week'));
  const [rows, setRows] = useState<MapRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedBooking, setSelectedBooking] = useState<Booking | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);

  const endDate = startDate.add(DAYS_WINDOW - 1, 'day');

  const days: Dayjs[] = [];
  for (let i = 0; i < DAYS_WINDOW; i++) {
    days.push(startDate.add(i, 'day'));
  }

  const fetchMap = useCallback(async () => {
    const end = startDate.add(DAYS_WINDOW - 1, 'day');
    setLoading(true);
    try {
      const [mapRes, roomsRes] = await Promise.all([
        getBookingMap(startDate.format('YYYY-MM-DD'), end.format('YYYY-MM-DD')),
        getRooms(),
      ]);

      // API returns flat booking array; normalize and group by room
      const rawBookings = mapRes.data as unknown as Record<string, unknown>[];

      const bookingsByRoom = new Map<string, Booking[]>();
      for (const raw of rawBookings) {
        const b: Booking = {
          id: raw.id as number,
          code: raw.code as string,
          room_number: raw.room_number as string,
          guest_name: raw.guest_name as string,
          checkin_date: raw.checkin_date as string,
          checkout_date: raw.checkout_date as string,
          adults: (raw.adults as number) || 0,
          children: (raw.children as number) || 0,
          status: raw.status as BookingStatus,
          created_at: (raw.created_at as string) || '',
          type_name: (raw.type_name || raw.room_type_name) as string | undefined,
          price_per_night: raw.price_per_night as number | undefined,
        };
        const list = bookingsByRoom.get(b.room_number) || [];
        list.push(b);
        bookingsByRoom.set(b.room_number, list);
      }

      // roomsRes.data may be { data: Room[] } or Room[] depending on cache
      const rooms = Array.isArray(roomsRes.data) ? roomsRes.data : (roomsRes.data as unknown as { data: typeof roomsRes.data }).data;

      const grouped: MapRow[] = rooms.map((room) => ({
        room_number: room.number,
        type_name: room.type_name,
        bookings: bookingsByRoom.get(room.number) || [],
      }));

      // Sort by room number
      grouped.sort((a, b) => a.room_number.localeCompare(b.room_number, undefined, { numeric: true }));

      setRows(grouped);
    } catch {
      message.error('Erro ao carregar mapa de reservas.');
    } finally {
      setLoading(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startDate]);

  useEffect(() => {
    fetchMap();
  }, [fetchMap]);

  const goToday = () => setStartDate(dayjs().startOf('week'));
  const goPrev = () => setStartDate((d) => d.subtract(7, 'day'));
  const goNext = () => setStartDate((d) => d.add(7, 'day'));

  const totalSlots = rows.length * DAYS_WINDOW;
  const occupiedSlots = rows.reduce((acc, row) => {
    return (
      acc +
      row.bookings.reduce((sum, b) => {
        const bStart = dayjs(b.checkin_date);
        const bEnd = dayjs(b.checkout_date);
        const overlapStart = bStart.isBefore(startDate) ? startDate : bStart;
        const overlapEnd = bEnd.isAfter(endDate) ? endDate : bEnd;
        const days = overlapEnd.diff(overlapStart, 'day');
        return sum + Math.max(0, days);
      }, 0)
    );
  }, 0);
  const occupancy = totalSlots > 0 ? Math.round((occupiedSlots / totalSlots) * 100) : 0;

  const handleAction = async (action: 'checkin' | 'checkout') => {
    if (!selectedBooking) return;
    setActionLoading(true);
    try {
      if (action === 'checkin') {
        await checkinBooking(selectedBooking.id);
        message.success('Check-in realizado com sucesso!');
      } else {
        await checkoutBooking(selectedBooking.id);
        message.success('Check-out realizado com sucesso!');
      }
      setModalOpen(false);
      setSelectedBooking(null);
      fetchMap();
    } catch {
      message.error('Erro ao realizar operacao.');
    } finally {
      setActionLoading(false);
    }
  };

  const ROOM_COL_WIDTH = 150;
  const DAY_COL_WIDTH = 80;
  const ROW_HEIGHT = 48;

  return (
    <AdminLayout>
      <div style={{ marginBottom: 16 }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 12,
          }}
        >
          <Title level={4} style={{ margin: 0 }}>
            Mapa de Reservas
          </Title>
          <Space>
            <Tag color="blue">Ocupacao: {occupancy}%</Tag>
          </Space>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 16,
            marginTop: 16,
          }}
        >
          <Button icon={<LeftOutlined />} onClick={goPrev}>
            Anterior
          </Button>
          <Text strong>
            Periodo: {startDate.format('DD MMM')} - {endDate.format('DD MMM YYYY')}
          </Text>
          <Button onClick={goToday}>Hoje</Button>
          <Button icon={<RightOutlined />} onClick={goNext}>
            Proximo
          </Button>
        </div>
      </div>

      <div
        style={{
          overflowX: 'auto',
          border: '1px solid #f0f0f0',
          borderRadius: 8,
          background: '#fff',
          opacity: loading ? 0.6 : 1,
          transition: 'opacity 0.2s',
        }}
      >
        {/* Header row */}
        <div style={{ display: 'flex', borderBottom: '2px solid #e8e8e8', position: 'sticky', top: 0, zIndex: 2, background: '#fff' }}>
          <div
            style={{
              minWidth: ROOM_COL_WIDTH,
              width: ROOM_COL_WIDTH,
              padding: '10px 12px',
              fontWeight: 600,
              borderRight: '1px solid #f0f0f0',
              background: '#fafafa',
            }}
          >
            Quarto
          </div>
          {days.map((d) => {
            const isWeekend = d.day() === 0 || d.day() === 6;
            return (
              <div
                key={d.format('YYYY-MM-DD')}
                style={{
                  minWidth: DAY_COL_WIDTH,
                  width: DAY_COL_WIDTH,
                  textAlign: 'center',
                  padding: '6px 4px',
                  fontSize: 12,
                  fontWeight: 600,
                  background: isWeekend ? '#f9f0ff' : '#fafafa',
                  borderRight: '1px solid #f0f0f0',
                }}
              >
                <div style={{ textTransform: 'capitalize' }}>{weekdayNames[d.day()]}</div>
                <div style={{ fontSize: 16 }}>{d.date()}</div>
              </div>
            );
          })}
        </div>

        {/* Room rows */}
        {rows.map((row) => (
          <div
            key={row.room_number}
            style={{
              display: 'flex',
              borderBottom: '1px solid #f0f0f0',
              position: 'relative',
              height: ROW_HEIGHT,
            }}
          >
            <div
              style={{
                minWidth: ROOM_COL_WIDTH,
                width: ROOM_COL_WIDTH,
                padding: '8px 12px',
                borderRight: '1px solid #f0f0f0',
                background: '#fafafa',
                display: 'flex',
                alignItems: 'center',
                fontSize: 13,
                fontWeight: 500,
                zIndex: 1,
              }}
            >
              <Text strong style={{ marginRight: 6 }}>
                {row.room_number}
              </Text>
              <Text type="secondary" style={{ fontSize: 11 }}>
                {row.type_name}
              </Text>
            </div>

            {/* Day cells background */}
            <div style={{ display: 'flex', position: 'relative', flex: 1 }}>
              {days.map((d) => {
                const isWeekend = d.day() === 0 || d.day() === 6;
                return (
                  <div
                    key={d.format('YYYY-MM-DD')}
                    style={{
                      minWidth: DAY_COL_WIDTH,
                      width: DAY_COL_WIDTH,
                      borderRight: '1px solid #f5f5f5',
                      background: isWeekend ? 'rgba(114,46,209,0.03)' : 'transparent',
                    }}
                  />
                );
              })}

              {/* Booking bars */}
              {row.bookings.map((booking) => {
                const bStart = dayjs(booking.checkin_date);
                const bEnd = dayjs(booking.checkout_date);

                const visibleStart = bStart.isBefore(startDate) ? startDate : bStart;
                const visibleEnd = bEnd.isAfter(endDate.add(1, 'day'))
                  ? endDate.add(1, 'day')
                  : bEnd;

                const offsetDays = visibleStart.diff(startDate, 'day');
                const spanDays = visibleEnd.diff(visibleStart, 'day');

                if (spanDays <= 0) return null;

                const cfg = statusConfig[booking.status] || statusConfig.pendente;

                return (
                  <div
                    key={booking.id}
                    onClick={() => {
                      setSelectedBooking(booking);
                      setModalOpen(true);
                    }}
                    style={{
                      position: 'absolute',
                      left: offsetDays * DAY_COL_WIDTH + 4,
                      top: 8,
                      width: spanDays * DAY_COL_WIDTH - 8,
                      height: ROW_HEIGHT - 16,
                      background: cfg.bg,
                      border: `1px solid ${cfg.border}`,
                      borderRadius: 6,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      paddingLeft: 8,
                      paddingRight: 8,
                      overflow: 'hidden',
                      whiteSpace: 'nowrap',
                      fontSize: 12,
                      fontWeight: 500,
                      color: cfg.color,
                      zIndex: 1,
                      transition: 'box-shadow 0.15s',
                    }}
                    onMouseEnter={(e) => {
                      (e.currentTarget as HTMLDivElement).style.boxShadow =
                        '0 2px 8px rgba(0,0,0,0.15)';
                    }}
                    onMouseLeave={(e) => {
                      (e.currentTarget as HTMLDivElement).style.boxShadow = 'none';
                    }}
                  >
                    {booking.guest_name}
                  </div>
                );
              })}
            </div>
          </div>
        ))}

        {rows.length === 0 && !loading && (
          <div style={{ padding: 48, textAlign: 'center' }}>
            <Text type="secondary">Nenhum quarto encontrado.</Text>
          </div>
        )}
      </div>

      {/* Booking detail modal */}
      <Modal
        title="Detalhes da Reserva"
        open={modalOpen}
        onCancel={() => {
          setModalOpen(false);
          setSelectedBooking(null);
        }}
        footer={
          selectedBooking ? (
            <Space>
              {selectedBooking.status === 'confirmada' && (
                <Button
                  type="primary"
                  loading={actionLoading}
                  onClick={() => handleAction('checkin')}
                >
                  Fazer check-in
                </Button>
              )}
              {selectedBooking.status === 'checkin' && (
                <Button
                  type="primary"
                  danger
                  loading={actionLoading}
                  onClick={() => handleAction('checkout')}
                >
                  Fazer check-out
                </Button>
              )}
              <Button onClick={() => setModalOpen(false)}>Fechar</Button>
            </Space>
          ) : null
        }
      >
        {selectedBooking && (
          <Descriptions column={1} bordered size="small">
            <Descriptions.Item label="Hospede">{selectedBooking.guest_name}</Descriptions.Item>
            <Descriptions.Item label="Quarto">
              {selectedBooking.room_number}
              {selectedBooking.type_name ? ` - ${selectedBooking.type_name}` : ''}
            </Descriptions.Item>
            <Descriptions.Item label="Check-in">
              {dayjs(selectedBooking.checkin_date).format('DD/MM/YYYY')}
            </Descriptions.Item>
            <Descriptions.Item label="Check-out">
              {dayjs(selectedBooking.checkout_date).format('DD/MM/YYYY')}
            </Descriptions.Item>
            <Descriptions.Item label="Noites">
              {dayjs(selectedBooking.checkout_date).diff(
                dayjs(selectedBooking.checkin_date),
                'day'
              )}
            </Descriptions.Item>
            {selectedBooking.price_per_night && (
              <Descriptions.Item label="Valor total">
                R${' '}
                {(
                  selectedBooking.price_per_night *
                  dayjs(selectedBooking.checkout_date).diff(
                    dayjs(selectedBooking.checkin_date),
                    'day'
                  )
                ).toFixed(2)}
              </Descriptions.Item>
            )}
            <Descriptions.Item label="Status">
              {getStatusTag(selectedBooking.status)}
            </Descriptions.Item>
            <Descriptions.Item label="Codigo">{selectedBooking.code}</Descriptions.Item>
          </Descriptions>
        )}
      </Modal>
    </AdminLayout>
  );
}
