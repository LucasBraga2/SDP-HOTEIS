import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Steps,
  Card,
  Tag,
  Button,
  Typography,
  Spin,
  Result,
  Descriptions,
  Row,
  Col,
} from 'antd';
import {
  TeamOutlined,
  CheckCircleOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import 'dayjs/locale/pt-br';
import { getAvailability } from '../services/api';
import type { AvailabilityResult } from '../types';

dayjs.locale('pt-br');

const { Title, Text, Paragraph } = Typography;

const bookingSteps = [
  { title: 'Datas' },
  { title: 'Quarto' },
  { title: 'Seus dados' },
  { title: 'Pagamento' },
];

function formatCurrency(value: number): string {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export default function Rooms() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const checkin = searchParams.get('checkin') || '';
  const checkout = searchParams.get('checkout') || '';
  const adults = Number(searchParams.get('adults') || 2);
  const children = Number(searchParams.get('children') || 0);
  const totalGuests = adults + children;

  const nights =
    checkin && checkout
      ? dayjs(checkout).diff(dayjs(checkin), 'day')
      : 0;

  const [availability, setAvailability] = useState<AvailabilityResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!checkin || !checkout) {
      setError('Datas de check-in e check-out são obrigatórias.');
      setLoading(false);
      return;
    }
    setLoading(true);
    getAvailability(checkin, checkout, totalGuests)
      .then((res) => {
        setAvailability(res.data);
        setError(null);
      })
      .catch(() => {
        setError('Erro ao buscar disponibilidade. Tente novamente.');
      })
      .finally(() => setLoading(false));
  }, [checkin, checkout, totalGuests]);

  const handleSelect = (typeId: string) => {
    const params = new URLSearchParams({
      checkin,
      checkout,
      adults: String(adults),
      children: String(children),
      roomType: typeId,
    });
    navigate(`/guest?${params.toString()}`);
  };

  if (error) {
    return (
      <div style={{ padding: 24, maxWidth: 1000, margin: '0 auto' }}>
        <Result
          status="warning"
          title="Ops!"
          subTitle={error}
          extra={
            <Button type="primary" onClick={() => navigate('/')}>
              Voltar ao início
            </Button>
          }
        />
      </div>
    );
  }

  const availableCount = availability.filter(
    (r) => r.available_rooms > 0 && r.capacity >= totalGuests
  ).length;

  return (
    <div style={{ padding: 24, maxWidth: 1100, margin: '0 auto' }}>
      <Steps current={1} items={bookingSteps} style={{ marginBottom: 32 }} />

      <Row gutter={24}>
        {/* Room list */}
        <Col xs={24} md={16}>
          <div style={{ marginBottom: 20 }}>
            <Title level={4} style={{ marginBottom: 4 }}>
              Quartos disponíveis
              {!loading && (
                <Text type="secondary" style={{ fontSize: 14, fontWeight: 400, marginLeft: 8 }}>
                  ({availableCount} {availableCount === 1 ? 'opção' : 'opções'})
                </Text>
              )}
            </Title>
          </div>

          {loading ? (
            <div style={{ textAlign: 'center', padding: 80 }}>
              <Spin size="large" />
              <Paragraph style={{ marginTop: 16 }}>
                Verificando disponibilidade...
              </Paragraph>
            </div>
          ) : availability.length === 0 ? (
            <Result
              status="info"
              title="Nenhum quarto encontrado"
              subTitle="Não há quartos disponíveis para o período e número de hóspedes selecionados."
              extra={
                <Button type="primary" onClick={() => navigate('/')}>
                  Alterar busca
                </Button>
              }
            />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {availability.map((room) => {
                const isAvailable = room.available_rooms > 0;
                const totalPrice = room.price_per_night * nights;
                const insufficientCapacity = room.capacity < totalGuests;
                const disabled = !isAvailable || insufficientCapacity;

                return (
                  <Card
                    key={room.type_id}
                    style={{
                      borderRadius: 8,
                      opacity: disabled ? 0.55 : 1,
                    }}
                  >
                    <Row gutter={16} align="middle">
                      {/* Photo placeholder */}
                      <Col xs={24} sm={8}>
                        <div
                          style={{
                            background: '#f0f0f0',
                            borderRadius: 6,
                            height: 140,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            color: '#bfbfbf',
                            fontSize: 13,
                          }}
                        >
                          Foto do quarto
                        </div>
                      </Col>

                      {/* Info */}
                      <Col xs={24} sm={10}>
                        <Title level={5} style={{ marginTop: 0, marginBottom: 4 }}>
                          {room.type_name}
                        </Title>
                        <Paragraph type="secondary" style={{ marginBottom: 8, fontSize: 13 }}>
                          {room.description}
                        </Paragraph>
                        <div style={{ marginBottom: 8 }}>
                          {room.amenities.map((a) => (
                            <Tag key={a} style={{ marginBottom: 4 }}>
                              {a}
                            </Tag>
                          ))}
                        </div>
                        <Text type="secondary" style={{ fontSize: 13 }}>
                          <TeamOutlined style={{ marginRight: 4 }} />
                          Até {room.capacity} hóspedes
                          {isAvailable && !insufficientCapacity && (
                            <span style={{ marginLeft: 12 }}>
                              {room.available_rooms} {room.available_rooms === 1 ? 'disponível' : 'disponíveis'}
                            </span>
                          )}
                        </Text>
                      </Col>

                      {/* Price + action */}
                      <Col xs={24} sm={6} style={{ textAlign: 'right' }}>
                        <div style={{ marginBottom: 4 }}>
                          <Text strong style={{ fontSize: 18, color: '#1677ff' }}>
                            {formatCurrency(totalPrice)}
                          </Text>
                        </div>
                        <Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 12 }}>
                          {formatCurrency(room.price_per_night)} / noite × {nights}
                        </Text>
                        {!isAvailable ? (
                          <Button disabled block size="small">Indisponível</Button>
                        ) : insufficientCapacity ? (
                          <Button disabled block size="small">Cap. insuficiente</Button>
                        ) : (
                          <Button
                            type="primary"
                            block
                            icon={<CheckCircleOutlined />}
                            onClick={() => handleSelect(room.type_id)}
                          >
                            Selecionar
                          </Button>
                        )}
                      </Col>
                    </Row>
                  </Card>
                );
              })}
            </div>
          )}
        </Col>

        {/* Summary sidebar */}
        <Col xs={24} md={8}>
          <Card
            title="Resumo da reserva"
            style={{ borderRadius: 8, position: 'sticky', top: 24 }}
          >
            <Descriptions column={1} size="small">
              <Descriptions.Item label="Check-in">
                {checkin ? dayjs(checkin).format('DD/MM/YYYY') : '—'}
              </Descriptions.Item>
              <Descriptions.Item label="Check-out">
                {checkout ? dayjs(checkout).format('DD/MM/YYYY') : '—'}
              </Descriptions.Item>
              <Descriptions.Item label="Noites">{nights}</Descriptions.Item>
              <Descriptions.Item label="Hóspedes">
                {adults} {adults === 1 ? 'adulto' : 'adultos'}
                {children > 0
                  ? `, ${children} ${children === 1 ? 'criança' : 'crianças'}`
                  : ''}
              </Descriptions.Item>
            </Descriptions>
          </Card>
        </Col>
      </Row>
    </div>
  );
}
