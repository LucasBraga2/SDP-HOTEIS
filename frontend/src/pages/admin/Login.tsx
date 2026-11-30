import { useState } from 'react';
import { Form, Input, Button, Typography, message, Checkbox } from 'antd';
import { LockOutlined, MailOutlined } from '@ant-design/icons';
import { useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';

const { Text } = Typography;

interface LoginForm {
  email: string;
  password: string;
  remember: boolean;
}

export default function Login() {
  const [loading, setLoading] = useState(false);
  const { login } = useAuth();
  const navigate = useNavigate();

  const onFinish = async (values: LoginForm) => {
    setLoading(true);
    try {
      await login(values.email, values.password);
      message.success('Login realizado com sucesso!');
      navigate('/admin/map');
    } catch (err: unknown) {
      const msg =
        err && typeof err === 'object' && 'response' in err
          ? (err as { response?: { data?: { detail?: string } } }).response?.data?.detail
          : undefined;
      message.error(msg || 'Credenciais invalidas. Tente novamente.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: '#fff',
      }}
    >
      <div style={{ width: 380, padding: '0 24px' }}>
        {/* Logo */}
        <div style={{ textAlign: 'center', marginBottom: 32 }}>
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: '50%',
              background: '#1677ff',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: 16,
            }}
          >
            <span style={{ color: '#fff', fontSize: 24, fontWeight: 700 }}>S</span>
          </div>
          <div>
            <Text strong style={{ fontSize: 20 }}>
              Serra Azul{' '}
              <Text type="secondary" style={{ fontSize: 20, fontWeight: 400 }}>
                · Gestão
              </Text>
            </Text>
          </div>
          <Text type="secondary" style={{ fontSize: 14 }}>
            Entre com sua conta da equipe
          </Text>
        </div>

        {/* Form */}
        <Form<LoginForm>
          layout="vertical"
          onFinish={onFinish}
          initialValues={{ email: 'admin@serraazul.com.br', password: '', remember: false }}
        >
          <Form.Item
            name="email"
            label="E-mail"
            rules={[
              { required: true, message: 'Informe o e-mail' },
              { type: 'email', message: 'E-mail invalido' },
            ]}
          >
            <Input prefix={<MailOutlined />} placeholder="admin@serraazul.com.br" size="large" />
          </Form.Item>

          <Form.Item
            name="password"
            label="Senha"
            rules={[{ required: true, message: 'Informe a senha' }]}
          >
            <Input.Password prefix={<LockOutlined />} placeholder="Senha" size="large" />
          </Form.Item>

          <Form.Item style={{ marginBottom: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <Form.Item name="remember" valuePropName="checked" noStyle>
                <Checkbox>Lembrar de mim</Checkbox>
              </Form.Item>
              <a href="#" onClick={(e) => e.preventDefault()} style={{ fontSize: 13 }}>
                Esqueci a senha
              </a>
            </div>
          </Form.Item>

          <Form.Item style={{ marginBottom: 16 }}>
            <Button type="primary" htmlType="submit" loading={loading} block size="large">
              Entrar
            </Button>
          </Form.Item>
        </Form>

        <div style={{ textAlign: 'center' }}>
          <Link to="/" style={{ fontSize: 13, color: '#8c8c8c' }}>
            ← Voltar ao site
          </Link>
        </div>
      </div>
    </div>
  );
}
