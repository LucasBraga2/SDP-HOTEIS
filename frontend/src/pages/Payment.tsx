import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Steps,
  Card,
  Input,
  Select,
  Button,
  Descriptions,
  Spin,
  Typography,
  Row,
  Col,
  message,
  Space,
  Alert,
} from 'antd';
import {
  CreditCardOutlined,
  QrcodeOutlined,
  LockOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import 'dayjs/locale/pt-br';
import { createBooking, processPayment, getRoomTypes } from '../services/api';
import type { RoomType } from '../types';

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

export default function Payment() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [messageApi, contextHolder] = message.useMessage();

  const checkin = searchParams.get('checkin') || '';
  const checkout = searchParams.get('checkout') || '';
  const adults = Number(searchParams.get('adults') || 2);
  const children = Number(searchParams.get('children') || 0);
  const roomTypeId = searchParams.get('roomType') || '';
  const guestName = searchParams.get('guestName') || '';
  const guestEmail = searchParams.get('guestEmail') || '';

  const nights =
    checkin && checkout ? dayjs(checkout).diff(dayjs(checkin), 'day') : 0;

  const [roomType, setRoomType] = useState<RoomType | null>(null);
  const [method, setMethod] = useState<'card' | 'pix'>('card');
  const [installments, setInstallments] = useState<number>(1);
  const [processing, setProcessing] = useState(false);

  useEffect(() => {
    if (!roomTypeId) return;
    getRoomTypes().then((res) => {
      const types = Array.isArray(res.data) ? res.data : (res.data as unknown as { data: RoomType[] }).data;
      const found = types.find((t: RoomType) => t.id === roomTypeId);
      if (found) setRoomType(found);
    });
  }, [roomTypeId]);

  const totalPrice = roomType ? roomType.price_per_night * nights : 0;

  const installmentOptions = [
    { value: 1, label: `1x de ${formatCurrency(totalPrice)} (sem juros)` },
    { value: 2, label: `2x de ${formatCurrency(totalPrice / 2)} (sem juros)` },
    { value: 3, label: `3x de ${formatCurrency(totalPrice / 3)} (sem juros)` },
  ];

  const pixCode = 'SERRA.AZUL.PIX.00020126580014BR.GOV.BCB.PIX0136test-pix-key-simulation';

  const handleFinalize = async () => {
    setProcessing(true);
    try {
      const bookingRes = await createBooking({
        room_type_id: roomTypeId,
        guest_name: guestName,
        guest_email: guestEmail,
        checkin_date: checkin,
        checkout_date: checkout,
        adults,
        children,
      });

      const booking = bookingRes.data;

      await processPayment(booking.id, method, totalPrice);

      messageApi.success('Reserva realizada com sucesso!');
      navigate(`/confirmed/${booking.id}`);
    } catch (err: unknown) {
      const errorMsg =
        err && typeof err === 'object' && 'response' in err
          ? (err as { response?: { data?: { detail?: string } } }).response?.data
              ?.detail || 'Erro ao processar reserva.'
          : 'Erro ao processar reserva.';
      messageApi.error(errorMsg);
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div style={{ padding: 24, maxWidth: 1000, margin: '0 auto' }}>
      {contextHolder}
      <Steps current={3} items={bookingSteps} style={{ marginBottom: 32 }} />

      <Row gutter={24}>
        {/* Payment Form */}
        <Col xs={24} md={14}>
          <Alert
            message="Ambiente de teste"
            description="Qualquer número de cartão é aceito. Pagamentos são simulados."
            type="info"
            showIcon
            style={{ marginBottom: 16 }}
          />

          <Title level={4} style={{ marginBottom: 16 }}>
            Forma de pagamento
          </Title>

          {/* Method cards side by side */}
          <Row gutter={12} style={{ marginBottom: 24 }}>
            <Col span={12}>
              <Card
                hoverable
                onClick={() => setMethod('card')}
                style={{
                  borderRadius: 8,
                  borderColor: method === 'card' ? '#1677ff' : '#d9d9d9',
                  borderWidth: 2,
                  textAlign: 'center',
                  cursor: 'pointer',
                }}
                styles={{ body: { padding: 20 } }}
              >
                <CreditCardOutlined style={{ fontSize: 28, color: method === 'card' ? '#1677ff' : '#8c8c8c', marginBottom: 8 }} />
                <div>
                  <Text strong style={{ color: method === 'card' ? '#1677ff' : undefined }}>
                    Cartão de crédito
                  </Text>
                </div>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  até 3x sem juros
                </Text>
              </Card>
            </Col>
            <Col span={12}>
              <Card
                hoverable
                onClick={() => setMethod('pix')}
                style={{
                  borderRadius: 8,
                  borderColor: method === 'pix' ? '#1677ff' : '#d9d9d9',
                  borderWidth: 2,
                  textAlign: 'center',
                  cursor: 'pointer',
                }}
                styles={{ body: { padding: 20 } }}
              >
                <QrcodeOutlined style={{ fontSize: 28, color: method === 'pix' ? '#1677ff' : '#8c8c8c', marginBottom: 8 }} />
                <div>
                  <Text strong style={{ color: method === 'pix' ? '#1677ff' : undefined }}>
                    Pix
                  </Text>
                </div>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  aprovação imediata
                </Text>
              </Card>
            </Col>
          </Row>

          {method === 'card' && (
            <Card style={{ borderRadius: 8, marginBottom: 16 }}>
              <Input
                placeholder="Número do cartão"
                size="large"
                prefix={<CreditCardOutlined />}
                style={{ marginBottom: 12 }}
                maxLength={19}
              />
              <Input
                placeholder="Nome impresso no cartão"
                size="large"
                style={{ marginBottom: 12 }}
              />
              <Row gutter={12} style={{ marginBottom: 12 }}>
                <Col span={12}>
                  <Input
                    placeholder="Validade (MM/AA)"
                    size="large"
                    maxLength={5}
                  />
                </Col>
                <Col span={12}>
                  <Input
                    placeholder="CVV"
                    size="large"
                    prefix={<LockOutlined />}
                    maxLength={4}
                  />
                </Col>
              </Row>
              <div>
                <Text strong style={{ display: 'block', marginBottom: 8, fontSize: 13 }}>
                  Parcelas
                </Text>
                <Select
                  value={installments}
                  onChange={setInstallments}
                  options={installmentOptions}
                  style={{ width: '100%' }}
                  size="large"
                />
              </div>
              <Paragraph
                type="secondary"
                style={{ marginTop: 12, marginBottom: 0, fontSize: 12 }}
              >
                <LockOutlined style={{ marginRight: 4 }} />
                Ambiente seguro. Seus dados estão protegidos.
              </Paragraph>
            </Card>
          )}

          {method === 'pix' && (
            <Card style={{ borderRadius: 8, marginBottom: 16, textAlign: 'center' }}>
              <div
                style={{
                  width: 180,
                  height: 180,
                  margin: '0 auto 16px',
                  background: '#f5f5f5',
                  border: '2px dashed #d9d9d9',
                  borderRadius: 8,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <QrcodeOutlined style={{ fontSize: 64, color: '#bfbfbf' }} />
              </div>
              <Text type="secondary" style={{ display: 'block', marginBottom: 12 }}>
                QR Code simulado — clique em "Pagar" para confirmar
              </Text>
              <div
                style={{
                  background: '#fafafa',
                  borderRadius: 6,
                  padding: '8px 12px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  fontSize: 12,
                  fontFamily: 'monospace',
                  maxWidth: '100%',
                  wordBreak: 'break-all',
                }}
              >
                <Text copyable={{ text: pixCode }} style={{ fontSize: 12, fontFamily: 'monospace' }}>
                  {pixCode.substring(0, 40)}...
                </Text>
              </div>
            </Card>
          )}

          <Button
            type="primary"
            size="large"
            block
            onClick={handleFinalize}
            loading={processing}
            disabled={processing}
            style={{ height: 48, fontSize: 16 }}
          >
            {processing ? 'Processando...' : `Pagar ${formatCurrency(totalPrice)}`}
          </Button>
        </Col>

        {/* Summary Sidebar */}
        <Col xs={24} md={10}>
          <Card
            title="Resumo da reserva"
            style={{ borderRadius: 8, position: 'sticky', top: 24 }}
          >
            <Descriptions column={1} size="small">
              <Descriptions.Item label="Hóspede">
                {guestName}
              </Descriptions.Item>
              <Descriptions.Item label="Quarto">
                {roomType?.name || '—'}
              </Descriptions.Item>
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
              <Descriptions.Item label="Diária">
                {roomType ? formatCurrency(roomType.price_per_night) : '—'}
              </Descriptions.Item>
              <Descriptions.Item label="Pagamento">
                {method === 'card'
                  ? `Cartão ${installments}x`
                  : 'Pix'}
              </Descriptions.Item>
              <Descriptions.Item label="Total">
                <strong style={{ fontSize: 18, color: '#1677ff' }}>
                  {formatCurrency(totalPrice)}
                </strong>
              </Descriptions.Item>
            </Descriptions>
          </Card>
        </Col>
      </Row>

      {processing && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(255,255,255,0.7)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
          }}
        >
          <Space direction="vertical" align="center">
            <Spin size="large" />
            <Text>Processando pagamento...</Text>
          </Space>
        </div>
      )}
    </div>
  );
}
