import { useEffect, useState, useMemo } from 'react';
import {
  Table,
  Input,
  Button,
  Modal,
  Form,
  Select,
  Tag,
  Switch,
  Avatar,
  Popconfirm,
  message,
  Typography,
  Space,
} from 'antd';
import { PlusOutlined, UserOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import AdminLayout from '../../components/AdminLayout';
import { getUsers, createUser, updateUser } from '../../services/api';
import type { User } from '../../types';

const { Title, Text } = Typography;
const { Search } = Input;

const roleConfig: Record<string, { color: string; label: string }> = {
  admin: { color: 'purple', label: 'Administrador' },
  administrador: { color: 'purple', label: 'Administrador' },
  recepcao: { color: 'blue', label: 'Recepcao' },
  governanca: { color: 'green', label: 'Governanca' },
};

function getInitials(name: string) {
  return name
    .split(' ')
    .map((w) => w[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);
}

function getRoleColor(role: string): string {
  const key = role.toLowerCase();
  return roleConfig[key]?.color || 'default';
}

function getRoleLabel(role: string): string {
  const key = role.toLowerCase();
  return roleConfig[key]?.label || role;
}

export default function Users() {
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [form] = Form.useForm();

  const fetchUsers = async () => {
    setLoading(true);
    try {
      const res = await getUsers();
      const list = Array.isArray(res.data) ? res.data : (res.data as unknown as { data: User[] }).data;
      setUsers(list);
    } catch {
      message.error('Erro ao carregar usuarios.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchUsers();
  }, []);

  const filteredUsers = useMemo(() => {
    if (!search.trim()) return users;
    const q = search.toLowerCase();
    return users.filter(
      (u) =>
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q)
    );
  }, [users, search]);

  const handleCreateUser = async (values: { name: string; email: string; role: string }) => {
    setCreating(true);
    try {
      await createUser(values);
      message.success('Usuario criado com sucesso! Um convite sera enviado ao e-mail.');
      setModalOpen(false);
      form.resetFields();
      fetchUsers();
    } catch {
      message.error('Erro ao criar usuario.');
    } finally {
      setCreating(false);
    }
  };

  const handleToggleActive = async (id: number, active: boolean) => {
    try {
      await updateUser(id, { active });
      message.success(active ? 'Usuario ativado.' : 'Usuario desativado.');
      fetchUsers();
    } catch {
      message.error('Erro ao atualizar usuario.');
    }
  };

  const columns = [
    {
      title: '',
      key: 'avatar',
      width: 50,
      render: (_: unknown, record: User) => (
        <Avatar style={{ backgroundColor: getRoleColor(record.role) === 'purple' ? '#722ed1' : getRoleColor(record.role) === 'blue' ? '#1677ff' : '#52c41a' }}>
          {getInitials(record.name)}
        </Avatar>
      ),
    },
    {
      title: 'Nome',
      dataIndex: 'name',
      key: 'name',
      sorter: (a: User, b: User) => a.name.localeCompare(b.name),
    },
    {
      title: 'E-mail',
      dataIndex: 'email',
      key: 'email',
    },
    {
      title: 'Perfil',
      dataIndex: 'role',
      key: 'role',
      render: (role: string) => <Tag color={getRoleColor(role)}>{getRoleLabel(role)}</Tag>,
    },
    {
      title: 'Ultimo acesso',
      dataIndex: 'last_login',
      key: 'last_login',
      render: (val: string | null) => (val ? dayjs(val).format('DD/MM/YYYY HH:mm') : 'Nunca'),
    },
    {
      title: 'Ativo',
      dataIndex: 'active',
      key: 'active',
      render: (active: boolean, record: User) => (
        <Switch checked={active} onChange={(checked) => handleToggleActive(record.id, checked)} />
      ),
    },
    {
      title: 'Acoes',
      key: 'actions',
      render: (_: unknown, record: User) => (
        <Popconfirm
          title="Desativar usuario?"
          description="O usuario perdera o acesso ao sistema."
          onConfirm={() => handleToggleActive(record.id, false)}
          okText="Confirmar"
          cancelText="Cancelar"
        >
          <Button type="text" danger size="small">
            Remover acesso
          </Button>
        </Popconfirm>
      ),
    },
  ];

  return (
    <AdminLayout>
      <Title level={4}>Usuarios</Title>

      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 16,
          flexWrap: 'wrap',
          gap: 12,
        }}
      >
        <Search
          placeholder="Buscar por nome, e-mail ou perfil..."
          allowClear
          style={{ maxWidth: 400 }}
          onChange={(e) => setSearch(e.target.value)}
          value={search}
        />
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setModalOpen(true)}>
          Novo usuario
        </Button>
      </div>

      <Table
        dataSource={filteredUsers}
        columns={columns}
        rowKey="id"
        loading={loading}
        pagination={{ pageSize: 15 }}
        size="middle"
      />

      {/* New user modal */}
      <Modal
        title="Novo Usuario"
        open={modalOpen}
        onCancel={() => {
          setModalOpen(false);
          form.resetFields();
        }}
        footer={null}
      >
        <Form form={form} layout="vertical" onFinish={handleCreateUser}>
          <Form.Item
            name="name"
            label="Nome"
            rules={[{ required: true, message: 'Informe o nome' }]}
          >
            <Input prefix={<UserOutlined />} placeholder="Nome completo" />
          </Form.Item>
          <Form.Item
            name="email"
            label="E-mail"
            rules={[
              { required: true, message: 'Informe o e-mail' },
              { type: 'email', message: 'E-mail invalido' },
            ]}
          >
            <Input placeholder="email@exemplo.com" />
          </Form.Item>
          <Form.Item
            name="role"
            label="Perfil"
            rules={[{ required: true, message: 'Selecione o perfil' }]}
          >
            <Select placeholder="Selecione o perfil">
              <Select.Option value="administrador">Administrador</Select.Option>
              <Select.Option value="recepcao">Recepcao</Select.Option>
              <Select.Option value="governanca">Governanca</Select.Option>
            </Select>
          </Form.Item>

          <Text type="secondary" style={{ display: 'block', marginBottom: 16, fontSize: 13 }}>
            Um convite com link para criar a senha sera enviado ao e-mail.
          </Text>

          <Form.Item style={{ marginBottom: 0, textAlign: 'right' }}>
            <Space>
              <Button
                onClick={() => {
                  setModalOpen(false);
                  form.resetFields();
                }}
              >
                Cancelar
              </Button>
              <Button type="primary" htmlType="submit" loading={creating}>
                Criar
              </Button>
            </Space>
          </Form.Item>
        </Form>
      </Modal>
    </AdminLayout>
  );
}
