import { useEffect, useState } from 'react';
import {
  Tabs,
  Table,
  Switch,
  Button,
  Modal,
  Form,
  Input,
  InputNumber,
  Select,
  Card,
  Popconfirm,
  message,
  Typography,
  Space,
  Row,
  Col,
} from 'antd';
import { PlusOutlined, DeleteOutlined } from '@ant-design/icons';
import AdminLayout from '../../components/AdminLayout';
import {
  getRooms,
  getRoomTypes,
  createRoom,
  updateRoom,
  deleteRoom,
  updateRoomType,
} from '../../services/api';
import type { Room, RoomType } from '../../types';

const { Title, Text } = Typography;

export default function RoomsConfig() {
  const [rooms, setRooms] = useState<Room[]>([]);
  const [types, setTypes] = useState<RoomType[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [loadingTypes, setLoadingTypes] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [form] = Form.useForm();

  // Editable type prices/capacities
  const [typeEdits, setTypeEdits] = useState<Record<string, { price: number; capacity: number }>>(
    {}
  );
  const [savingType, setSavingType] = useState<string | null>(null);

  const fetchRooms = async () => {
    setLoadingRooms(true);
    try {
      const res = await getRooms();
      const list = Array.isArray(res.data) ? res.data : (res.data as unknown as { data: Room[] }).data;
      setRooms(list);
    } catch {
      message.error('Erro ao carregar quartos.');
    } finally {
      setLoadingRooms(false);
    }
  };

  const fetchTypes = async () => {
    setLoadingTypes(true);
    try {
      const res = await getRoomTypes();
      const list = Array.isArray(res.data) ? res.data : (res.data as unknown as { data: RoomType[] }).data;
      setTypes(list);
      const edits: Record<string, { price: number; capacity: number }> = {};
      list.forEach((t: RoomType) => {
        edits[t.id] = { price: t.price_per_night, capacity: t.capacity };
      });
      setTypeEdits(edits);
    } catch {
      message.error('Erro ao carregar tipos.');
    } finally {
      setLoadingTypes(false);
    }
  };

  useEffect(() => {
    fetchRooms();
    fetchTypes();
  }, []);

  const handleCreateRoom = async (values: { number: string; type_id: string; floor: number }) => {
    setCreating(true);
    try {
      await createRoom(values);
      message.success('Quarto criado com sucesso!');
      setModalOpen(false);
      form.resetFields();
      fetchRooms();
    } catch {
      message.error('Erro ao criar quarto.');
    } finally {
      setCreating(false);
    }
  };

  const handleToggleActive = async (num: string, active: boolean) => {
    try {
      await updateRoom(num, active);
      message.success(active ? 'Quarto ativado.' : 'Quarto desativado.');
      fetchRooms();
    } catch {
      message.error('Erro ao atualizar quarto.');
    }
  };

  const handleDeleteRoom = async (num: string) => {
    try {
      await deleteRoom(num);
      message.success('Quarto excluido.');
      fetchRooms();
    } catch {
      message.error('Erro ao excluir quarto.');
    }
  };

  const handleSaveType = async (id: string) => {
    const edit = typeEdits[id];
    if (!edit) return;
    setSavingType(id);
    try {
      await updateRoomType(id, { price_per_night: edit.price, capacity: edit.capacity });
      message.success('Tipo atualizado com sucesso!');
      fetchTypes();
    } catch {
      message.error('Erro ao atualizar tipo.');
    } finally {
      setSavingType(null);
    }
  };

  const roomColumns = [
    {
      title: 'Numero',
      dataIndex: 'number',
      key: 'number',
      sorter: (a: Room, b: Room) => a.number.localeCompare(b.number),
    },
    {
      title: 'Tipo',
      dataIndex: 'type_name',
      key: 'type_name',
    },
    {
      title: 'Andar',
      dataIndex: 'floor',
      key: 'floor',
      sorter: (a: Room, b: Room) => a.floor - b.floor,
    },
    {
      title: 'Capacidade',
      dataIndex: 'capacity',
      key: 'capacity',
    },
    {
      title: 'Diaria',
      dataIndex: 'price_per_night',
      key: 'price_per_night',
      render: (v: number | string) => `R$ ${Number(v).toFixed(2)}`,
    },
    {
      title: 'Ativo',
      dataIndex: 'active',
      key: 'active',
      render: (active: boolean, record: Room) => (
        <Switch checked={active} onChange={(checked) => handleToggleActive(record.number, checked)} />
      ),
    },
    {
      title: 'Acoes',
      key: 'actions',
      render: (_: unknown, record: Room) => (
        <Popconfirm
          title="Excluir quarto?"
          description="Esta acao nao pode ser desfeita."
          onConfirm={() => handleDeleteRoom(record.number)}
          okText="Excluir"
          cancelText="Cancelar"
        >
          <Button type="text" danger icon={<DeleteOutlined />} />
        </Popconfirm>
      ),
    },
  ];

  return (
    <AdminLayout>
      <Title level={4}>Quartos e Tarifas</Title>

      <Tabs
        defaultActiveKey="rooms"
        items={[
          {
            key: 'rooms',
            label: 'Quartos',
            children: (
              <>
                <div style={{ marginBottom: 16, display: 'flex', justifyContent: 'flex-end' }}>
                  <Button type="primary" icon={<PlusOutlined />} onClick={() => setModalOpen(true)}>
                    Novo quarto
                  </Button>
                </div>
                <Table
                  dataSource={rooms}
                  columns={roomColumns}
                  rowKey="number"
                  loading={loadingRooms}
                  pagination={{ pageSize: 20 }}
                  size="middle"
                />
              </>
            ),
          },
          {
            key: 'types',
            label: 'Tipos e tarifas',
            children: (
              <Row gutter={[16, 16]}>
                {loadingTypes ? (
                  <Col span={24}>
                    <Text type="secondary">Carregando...</Text>
                  </Col>
                ) : (
                  types.map((t) => {
                    const edit = typeEdits[t.id] || { price: t.price_per_night, capacity: t.capacity };
                    const roomCount = rooms.filter((r) => r.type_id === t.id).length;
                    return (
                      <Col xs={24} sm={12} lg={8} key={t.id}>
                        <Card
                          title={t.name}
                          extra={
                            <Text type="secondary">
                              {roomCount} quarto{roomCount !== 1 ? 's' : ''}
                            </Text>
                          }
                        >
                          <Space direction="vertical" size="middle" style={{ width: '100%' }}>
                            <div>
                              <Text type="secondary" style={{ display: 'block', marginBottom: 4 }}>
                                Diaria (R$)
                              </Text>
                              <InputNumber
                                value={edit.price}
                                min={0}
                                step={10}
                                precision={2}
                                style={{ width: '100%' }}
                                onChange={(v) =>
                                  setTypeEdits((prev) => ({
                                    ...prev,
                                    [t.id]: { ...prev[t.id], price: v || 0 },
                                  }))
                                }
                              />
                            </div>
                            <div>
                              <Text type="secondary" style={{ display: 'block', marginBottom: 4 }}>
                                Capacidade (hospedes)
                              </Text>
                              <InputNumber
                                value={edit.capacity}
                                min={1}
                                max={10}
                                style={{ width: '100%' }}
                                onChange={(v) =>
                                  setTypeEdits((prev) => ({
                                    ...prev,
                                    [t.id]: { ...prev[t.id], capacity: v || 1 },
                                  }))
                                }
                              />
                            </div>
                            <Button
                              type="primary"
                              block
                              loading={savingType === t.id}
                              onClick={() => handleSaveType(t.id)}
                            >
                              Salvar
                            </Button>
                          </Space>
                        </Card>
                      </Col>
                    );
                  })
                )}
              </Row>
            ),
          },
        ]}
      />

      {/* New room modal */}
      <Modal
        title="Novo Quarto"
        open={modalOpen}
        onCancel={() => {
          setModalOpen(false);
          form.resetFields();
        }}
        footer={null}
      >
        <Form form={form} layout="vertical" onFinish={handleCreateRoom}>
          <Form.Item
            name="number"
            label="Numero"
            rules={[{ required: true, message: 'Informe o numero do quarto' }]}
          >
            <Input placeholder="Ex: 101" />
          </Form.Item>
          <Form.Item
            name="type_id"
            label="Tipo"
            rules={[{ required: true, message: 'Selecione o tipo' }]}
          >
            <Select placeholder="Selecione o tipo">
              {types.map((t) => (
                <Select.Option key={t.id} value={t.id}>
                  {t.name}
                </Select.Option>
              ))}
            </Select>
          </Form.Item>
          <Form.Item
            name="floor"
            label="Andar"
            rules={[{ required: true, message: 'Informe o andar' }]}
          >
            <InputNumber min={1} max={20} style={{ width: '100%' }} placeholder="Ex: 1" />
          </Form.Item>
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
