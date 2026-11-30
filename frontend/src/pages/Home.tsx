import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import {
  DatePicker,
  InputNumber,
  Button,
  Typography,
  Row,
  Col,
} from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import dayjs, { Dayjs } from 'dayjs';
import 'dayjs/locale/pt-br';

dayjs.locale('pt-br');

const { Text } = Typography;
const { RangePicker } = DatePicker;

export default function Home() {
  const navigate = useNavigate();
  const [dates, setDates] = useState<[Dayjs | null, Dayjs | null] | null>(null);
  const [adults, setAdults] = useState<number>(2);
  const [children, setChildren] = useState<number>(0);

  const handleSearch = () => {
    if (!dates || !dates[0] || !dates[1]) return;
    const params = new URLSearchParams({
      checkin: dates[0].format('YYYY-MM-DD'),
      checkout: dates[1].format('YYYY-MM-DD'),
      adults: String(adults),
      children: String(children),
    });
    navigate(`/rooms?${params.toString()}`);
  };

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      {/* Header */}
      <header
        style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          zIndex: 100,
          background: '#fff',
          borderBottom: '1px solid #f0f0f0',
          padding: '0 32px',
          height: 64,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div
            style={{
              width: 36,
              height: 36,
              borderRadius: '50%',
              background: '#1677ff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <span style={{ color: '#fff', fontSize: 16, fontWeight: 700 }}>S</span>
          </div>
          <Text strong style={{ fontSize: 16 }}>Hotel Serra Azul</Text>
        </div>
        <nav style={{ display: 'flex', alignItems: 'center', gap: 24 }}>
          <a href="#quartos" style={{ color: '#595959', textDecoration: 'none', fontSize: 14 }}>
            Quartos
          </a>
          <a href="#contato" style={{ color: '#595959', textDecoration: 'none', fontSize: 14 }}>
            Contato
          </a>
          <Button type="primary" size="middle" onClick={() => {
            const el = document.getElementById('booking-section');
            if (el) el.scrollIntoView({ behavior: 'smooth' });
          }}>
            Reservar
          </Button>
        </nav>
      </header>

      {/* Hero Section */}
      <section
        style={{
          marginTop: 64,
          flex: 1,
          background: '#e8e8e8',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          minHeight: 'calc(100vh - 64px - 60px)',
          textAlign: 'center',
          padding: '60px 24px',
          position: 'relative',
        }}
      >
        <Text
          style={{
            fontSize: 13,
            letterSpacing: 3,
            color: '#8c8c8c',
            textTransform: 'uppercase',
            marginBottom: 16,
            display: 'block',
          }}
        >
          Campos do Jordão · SP
        </Text>
        <h1
          style={{
            fontSize: 48,
            fontWeight: 300,
            color: '#262626',
            margin: '0 0 16px',
            lineHeight: 1.2,
          }}
        >
          Descanse entre<br />as montanhas
        </h1>
        <Text
          style={{
            fontSize: 16,
            color: '#8c8c8c',
            marginBottom: 32,
            display: 'block',
            maxWidth: 480,
          }}
        >
          Conforto e tranquilidade na Serra da Mantiqueira. Sua hospedagem perfeita em meio à natureza.
        </Text>
        <Button
          type="primary"
          size="large"
          onClick={() => {
            const el = document.getElementById('booking-section');
            if (el) el.scrollIntoView({ behavior: 'smooth' });
          }}
          style={{ height: 48, paddingInline: 32, fontSize: 16 }}
        >
          Reservar agora
        </Button>
      </section>

      {/* Booking Search Section */}
      <section
        id="booking-section"
        style={{
          background: '#fff',
          padding: '48px 24px',
          maxWidth: 900,
          margin: '0 auto',
          width: '100%',
        }}
      >
        <Text strong style={{ fontSize: 20, display: 'block', marginBottom: 24 }}>
          Reserve sua estadia
        </Text>
        <Row gutter={[16, 16]} align="bottom">
          <Col xs={24} md={10}>
            <Text strong style={{ display: 'block', marginBottom: 8, fontSize: 13, color: '#595959' }}>
              Check-in / Check-out
            </Text>
            <RangePicker
              style={{ width: '100%' }}
              format="DD/MM/YYYY"
              disabledDate={(current) => current && current < dayjs().startOf('day')}
              onChange={(values) =>
                setDates(values as [Dayjs | null, Dayjs | null] | null)
              }
              placeholder={['Check-in', 'Check-out']}
              size="large"
            />
          </Col>
          <Col xs={12} md={4}>
            <Text strong style={{ display: 'block', marginBottom: 8, fontSize: 13, color: '#595959' }}>
              Adultos
            </Text>
            <InputNumber
              min={1}
              max={6}
              value={adults}
              onChange={(v) => setAdults(v ?? 1)}
              style={{ width: '100%' }}
              size="large"
            />
          </Col>
          <Col xs={12} md={4}>
            <Text strong style={{ display: 'block', marginBottom: 8, fontSize: 13, color: '#595959' }}>
              Crianças
            </Text>
            <InputNumber
              min={0}
              max={4}
              value={children}
              onChange={(v) => setChildren(v ?? 0)}
              style={{ width: '100%' }}
              size="large"
            />
          </Col>
          <Col xs={24} md={6}>
            <Button
              type="primary"
              icon={<SearchOutlined />}
              size="large"
              block
              onClick={handleSearch}
              disabled={!dates || !dates[0] || !dates[1]}
            >
              Buscar quartos
            </Button>
          </Col>
        </Row>
      </section>

      {/* Footer */}
      <footer
        id="contato"
        style={{
          background: '#fafafa',
          borderTop: '1px solid #f0f0f0',
          padding: '24px 32px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 16,
        }}
      >
        <div>
          <Text type="secondary" style={{ fontSize: 13 }}>
            Av. Frei Orestes Girardi, 3549 — Campos do Jordão, SP
          </Text>
          <br />
          <Text type="secondary" style={{ fontSize: 13 }}>
            (12) 3663-1234
          </Text>
        </div>
        <Link to="/admin/login" style={{ fontSize: 13, color: '#8c8c8c' }}>
          Área do hotel
        </Link>
      </footer>
    </div>
  );
}
