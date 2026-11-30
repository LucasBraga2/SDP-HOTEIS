import React from 'react';
import { useState } from 'react';
import { Layout, Menu, Button, Typography, Space, Avatar, Breadcrumb } from 'antd';
import {
  CalendarOutlined,
  AppstoreOutlined,
  TeamOutlined,
  LogoutOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
} from '@ant-design/icons';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';

const { Header, Sider, Content } = Layout;
const { Text } = Typography;

interface AdminLayoutProps {
  children: React.ReactNode;
}

const menuItems = [
  {
    key: '/admin/map',
    icon: <CalendarOutlined />,
    label: 'Mapa de reservas',
  },
  {
    key: '/admin/rooms',
    icon: <AppstoreOutlined />,
    label: 'Quartos',
  },
  {
    key: '/admin/users',
    icon: <TeamOutlined />,
    label: 'Usuarios',
  },
];

const breadcrumbMap: Record<string, string> = {
  '/admin/map': 'Mapa de reservas',
  '/admin/rooms': 'Quartos',
  '/admin/users': 'Usuários',
};

function getInitials(name: string): string {
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');
}

export default function AdminLayout({ children }: AdminLayoutProps) {
  const [collapsed, setCollapsed] = useState(true);
  const navigate = useNavigate();
  const location = useLocation();
  const { user, logout } = useAuth();

  const handleLogout = () => {
    logout();
    navigate('/admin/login');
  };

  const initials = user?.name ? getInitials(user.name) : 'U';
  const currentPage = breadcrumbMap[location.pathname] || '';

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Sider
        collapsible
        collapsed={collapsed}
        onCollapse={setCollapsed}
        trigger={null}
        theme="dark"
        breakpoint="lg"
        collapsedWidth={80}
        width={240}
        style={{ position: 'fixed', left: 0, top: 0, bottom: 0, zIndex: 10 }}
      >
        <div
          style={{
            height: 64,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            borderBottom: '1px solid rgba(255,255,255,0.1)',
          }}
        >
          <Text
            strong
            style={{ color: '#fff', fontSize: collapsed ? 14 : 16, textAlign: 'center' }}
          >
            {collapsed ? 'SA' : 'Serra Azul'}
          </Text>
        </div>
        <Menu
          theme="dark"
          mode="inline"
          selectedKeys={[location.pathname]}
          items={menuItems}
          onClick={({ key }) => navigate(key)}
        />
      </Sider>
      <Layout style={{ marginLeft: collapsed ? 80 : 240, transition: 'margin-left 0.2s' }}>
        <Header
          style={{
            background: '#fff',
            padding: '0 24px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            borderBottom: '1px solid #f0f0f0',
            position: 'sticky',
            top: 0,
            zIndex: 9,
          }}
        >
          <Space>
            <Button
              type="text"
              icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
              onClick={() => setCollapsed(!collapsed)}
            />
            <Text strong style={{ fontSize: 16 }}>
              Pousada Serra Azul
            </Text>
          </Space>
          <Space size={12}>
            <Avatar
              size={36}
              style={{ background: '#1677ff', fontWeight: 600, fontSize: 14 }}
            >
              {initials}
            </Avatar>
            {user && <Text>{user.name}</Text>}
            <Button
              type="text"
              icon={<LogoutOutlined />}
              onClick={handleLogout}
            >
              Sair
            </Button>
          </Space>
        </Header>
        <Content style={{ margin: 24 }}>
          {currentPage && (
            <Breadcrumb
              style={{ marginBottom: 16 }}
              items={[
                { title: 'Admin' },
                { title: currentPage },
              ]}
            />
          )}
          {children}
        </Content>
      </Layout>
    </Layout>
  );
}
