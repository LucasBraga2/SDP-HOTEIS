import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Steps,
  Form,
  Input,
  Select,
  Button,
  Card,
  Descriptions,
  Typography,
  Row,
  Col,
} from 'antd';
import { UserOutlined, MailOutlined, PhoneOutlined, IdcardOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import 'dayjs/locale/pt-br';
import { getRoomTypes } from '../services/api';
import type { RoomType } from '../types';

dayjs.locale('pt-br');

const { Title } = Typography;
const { TextArea } = Input;

const bookingSteps = [
  { title: 'Datas' },
  { title: 'Quarto' },
  { title: 'Seus dados' },
  { title: 'Pagamento' },
];

function formatCurrency(value: number): string {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

const arrivalOptions = [
  { value: '14:00', label: '14:00 — 15:00' },
  { value: '15:00', label: '15:00 — 16:00' },
  { value: '16:00', label: '16:00 — 17:00' },
  { value: '17:00', label: '17:00 — 18:00' },
  { value: '18:00', label: '18:00 — 19:00' },
  { value: '19:00', label: '19:00 — 20:00' },
  { value: '20:00', label: 'Após 20:00' },
];

interface GuestFields {
  name: string;
  email: string;
  phone: string;
  document: string;
  arrivalTime: string;
  observations: string;
}

export default function GuestForm() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [form] = Form.useForm<GuestFields>();

  const checkin = searchParams.get('checkin') || '';
  const checkout = searchParams.get('checkout') || '';
  const adults = Number(searchParams.get('adults') || 2);
  const children = Number(searchParams.get('children') || 0);
  const roomTypeId = searchParams.get('roomType') || '';

  const nights =
    checkin && checkout ? dayjs(checkout).diff(dayjs(checkin), 'day') : 0;

  const [roomType, setRoomType] = useState<RoomType | null>(null);

  useEffect(() => {
    if (!roomTypeId) return;
    getRoomTypes().then((res) => {
      const types = Array.isArray(res.data) ? res.data : (res.data as unknown as { data: RoomType[] }).data;
      const found = types.find((t: RoomType) => t.id === roomTypeId);
      if (found) setRoomType(found);
    });
  }, [roomTypeId]);

  // Pre-fill form from URL params (back navigation support)
  useEffect(() => {
    const guestName = searchParams.get('guestName');
    const guestEmail = searchParams.get('guestEmail');
    const guestPhone = searchParams.get('guestPhone');
    const guestDoc = searchParams.get('guestDoc');
    if (guestName || guestEmail) {
      form.setFieldsValue({
        name: guestName || '',
        email: guestEmail || '',
        phone: guestPhone || '',
        document: guestDoc || '',
      });
    }
  }, [searchParams, form]);

  const handleSubmit = (values: GuestFields) => {
    const params = new URLSearchParams({
      checkin,
      checkout,
      adults: String(adults),
      children: String(children),
      roomType: roomTypeId,
      guestName: values.name,
      guestEmail: values.email,
      guestPhone: values.phone || '',
      guestDoc: values.document || '',
    });
    navigate(`/payment?${params.toString()}`);
  };

  const totalPrice = roomType ? roomType.price_per_night * nights : 0;

  return (
    <div style={{ padding: 24, maxWidth: 1000, margin: '0 auto' }}>
      <Steps current={2} items={bookingSteps} style={{ marginBottom: 32 }} />

      <Row gutter={24}>
        {/* Guest Form */}
        <Col xs={24} md={14}>
          <Card style={{ borderRadius: 8 }}>
            <Title level={4} style={{ marginTop: 0 }}>
              Dados do hóspede
            </Title>
            <Form
              form={form}
              layout="vertical"
              onFinish={handleSubmit}
              requiredMark="optional"
            >
              <Form.Item
                name="name"
                label="Nome completo"
                rules={[{ required: true, message: 'Informe seu nome completo' }]}
              >
                <Input
                  prefix={<UserOutlined />}
                  placeholder="Nome completo"
                  size="large"
                />
              </Form.Item>

              <Form.Item
                name="email"
                label="E-mail"
                rules={[
                  { required: true, message: 'Informe seu e-mail' },
                  { type: 'email', message: 'Informe um e-mail válido' },
                ]}
              >
                <Input
                  prefix={<MailOutlined />}
                  placeholder="email@exemplo.com"
                  size="large"
                />
              </Form.Item>

              <Row gutter={16}>
                <Col xs={24} md={12}>
                  <Form.Item name="phone" label="Telefone">
                    <Input
                      prefix={<PhoneOutlined />}
                      placeholder="(00) 00000-0000"
                      size="large"
                    />
                  </Form.Item>
                </Col>
                <Col xs={24} md={12}>
                  <Form.Item name="document" label="CPF">
                    <Input
                      prefix={<IdcardOutlined />}
                      placeholder="000.000.000-00"
                      size="large"
                    />
                  </Form.Item>
                </Col>
              </Row>

              <Form.Item name="arrivalTime" label="Previsão de chegada">
                <Select
                  placeholder="Selecione o horário"
                  options={arrivalOptions}
                  size="large"
                  allowClear
                />
              </Form.Item>

              <Form.Item name="observations" label="Observações">
                <TextArea
                  placeholder="Alguma solicitação especial? (opcional)"
                  rows={3}
                  maxLength={500}
                  showCount
                />
              </Form.Item>

              <Form.Item>
                <Button type="primary" htmlType="submit" size="large" block>
                  Continuar para pagamento
                </Button>
              </Form.Item>
            </Form>
          </Card>
        </Col>

        {/* Summary Sidebar */}
        <Col xs={24} md={10}>
          <Card
            title="Resumo da reserva"
            style={{ borderRadius: 8, position: 'sticky', top: 24 }}
          >
            <Descriptions column={1} size="small">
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
              <Descriptions.Item label="Total">
                <strong style={{ fontSize: 16, color: '#1677ff' }}>
                  {formatCurrency(totalPrice)}
                </strong>
              </Descriptions.Item>
            </Descriptions>
          </Card>
        </Col>
      </Row>
    </div>
  );
}
