import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { confirmAction } from '../utils/confirmDialog';
import { createPortal } from 'react-dom';
import AppShell from '../components/AppShell';
import Icon from '../components/Icon';
import CurrencyInput from '../components/ui/CurrencyInput';
import DatePickerInput from '../components/ui/DatePickerInput';
import SkeletonState from '../components/ui/SkeletonState';
import { formatVietnamDate } from '../utils/dateHelpers';
import { getStoredUser } from '../utils/storage';
import { getEffectivePosition, isVicePrincipal } from '../utils/roleWorkspaceConfig';

const isKitchenHelperStaff = (u) =>
  Boolean(u && u.role === 'chef' && getEffectivePosition(u) === 'kitchen_helper');

const historyTagStyle = {
  display: 'inline-block',
  marginLeft: 6,
  padding: '1px 7px',
  borderRadius: 999,
  fontSize: 11.5,
  fontWeight: 700,
  background: '#fffbeb',
  color: '#b45309',
  border: '1px solid #fde68a',
  verticalAlign: 'middle'
};
import {
  addAssetMaintenance,
  approveProcurementRequest,
  createAsset,
  createProcurementItem,
  createProcurementRequest,
  createPurchaseOrder,
  deleteAsset,
  getAssets,
  getProcurementRequests,
  getPurchaseOrders,
  getProcurementSuppliers,
  liquidateAsset,
  updatePurchaseOrderDetails,
  updatePurchaseOrderStatus
} from '../api/procurement';

const money = (value) => `${Number(value || 0).toLocaleString('vi-VN')} đ`;
const dateInputValue = (date = new Date()) => {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
};
const deliveryDateState = (value) => {
  if (!value) return { label: 'Chưa khai báo', invalid: true };
  const date = new Date(value);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (Number.isNaN(date.getTime()) || date < today) return { label: 'Cần cập nhật', invalid: true };
  return { label: formatVietnamDate(date), invalid: false };
};
const assetStatus = (status) => ({
  active: ['Đang sử dụng', 'success'],
  maintenance: ['Cần bảo trì', 'warning'],
  liquidated: ['Đã thanh lý', 'neutral'],
  broken: ['Hỏng / chờ xử lý', 'danger']
}[status] || [status || 'Chưa cập nhật', 'neutral']);
const requestStatus = (status) => ({
  pending: ['Chờ phê duyệt', 'warning'],
  approved_l1: ['Đã duyệt cấp 1', 'info'],
  approved_l2: ['Đã phê duyệt', 'success'],
  purchased: ['Đã mua', 'success'],
  rejected: ['Từ chối', 'danger']
}[status] || [status || 'Chờ phê duyệt', 'neutral']);

export default function AssetManagement() {
  const storedUser = getStoredUser();
  const role = storedUser?.role || '';
  // Phó hiệu trưởng phụ trách chuyên môn & bán trú: chỉ gửi/duyệt chuyên môn cấp 1 đề xuất vật tư & báo bảo trì thiết bị;
  // KHÔNG gọi API Đơn đặt hàng / Nhà cung cấp tài chính, không nhập nguyên giá tài sản hay thanh lý.
  const isVicePrincipalUser = isVicePrincipal(storedUser);
  // Nhân viên phụ bếp / cấp dưỡng không tạo đề xuất mua sắm tài sản
  const isKitchenHelperUser = isKitchenHelperStaff(storedUser);
  const canCreateAssets = ['admin', 'principal'].includes(role) && !isVicePrincipalUser;
  const canReportMaintenance = ['admin', 'principal'].includes(role);
  const canLiquidateAssets = canCreateAssets;
  const canViewAssets = ['admin', 'principal', 'accountant'].includes(role);
  const canViewOrders = ['admin', 'principal', 'accountant'].includes(role) && !isVicePrincipalUser;
  const canManageOrders = canViewOrders;
  const canReviewLevel2 = ['admin', 'principal'].includes(role) && !isVicePrincipalUser;
  const canReviewLevel1 = isVicePrincipalUser;
  const canCreateRequests = !isKitchenHelperUser;
  const [activeTab, setActiveTab] = useState(
    canViewOrders ? 'assets' : 'requests'
  );
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState(null);
  const [assets, setAssets] = useState([]);
  const [requests, setRequests] = useState([]);
  const [requestPages, setRequestPages] = useState({ normal: 1, urgent: 1, critical: 1 });
  const [orders, setOrders] = useState([]);
  const [showAssetModal, setShowAssetModal] = useState(false);
  const [showMaintenanceModal, setShowMaintenanceModal] = useState(false);
  const [showRequestModal, setShowRequestModal] = useState(false);
  const [showOrderModal, setShowOrderModal] = useState(false);
  const [editingOrder, setEditingOrder] = useState(null);
  const [orderDraft, setOrderDraft] = useState(null);
  const [suppliers, setSuppliers] = useState([]);
  const [suppliersLoaded, setSuppliersLoaded] = useState(false);
  const [selectedAsset, setSelectedAsset] = useState(null);
  const [liquidateModal, setLiquidateModal] = useState({ open: false, assetId: '', assetName: '', reason: '' });
  const [approveModal, setApproveModal] = useState({
    open: false,
    requestId: '',
    requestReason: '',
    approvalNote: ''
  });
  const [rejectModal, setRejectModal] = useState({ open: false, requestId: '', requestReason: '', reason: 'Chưa phù hợp với nhu cầu hoặc ngân sách hiện tại.' });
  const [newAssetForm, setNewAssetForm] = useState({
    itemId: '', name: '', category: 'equipment', originalCost: 5000000, location: '', serialNumber: ''
  });
  const [maintenanceForm, setMaintenanceForm] = useState({ description: '', cost: 0, contractor: '', note: '' });
  const [newRequestForm, setNewRequestForm] = useState({
    reason: '', category: 'equipment', urgency: 'normal', items: [{ itemName: '', quantity: 1, unit: 'cái', estimatedPrice: 0 }]
  });

  const feedback = (type, text) => {
    setMessage({ type, text });
    window.setTimeout(() => setMessage(null), 4500);
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [assetRes, requestRes, orderRes, supplierRes] = await Promise.all([
        canViewAssets ? getAssets() : Promise.resolve({ data: { data: [] } }),
        getProcurementRequests(),
        canViewOrders ? getPurchaseOrders() : Promise.resolve({ data: { data: [] } }),
        canViewOrders
          ? getProcurementSuppliers().catch(() => ({ data: { data: null } }))
          : Promise.resolve({ data: { data: null } })
      ]);
      setAssets(assetRes.data.data || []);
      setRequests(requestRes.data.data || []);
      setOrders(orderRes.data.data || []);
      if (Array.isArray(supplierRes.data?.data)) {
        setSuppliers(supplierRes.data.data);
        setSuppliersLoaded(true);
      }
    } catch (err) {
      console.error('Lỗi tải dữ liệu cơ sở vật chất:', err);
      feedback('error', err.response?.data?.message || 'Không thể tải dữ liệu cơ sở vật chất.');
    } finally {
      setLoading(false);
    }
  }, [canViewAssets, canViewOrders]);

  const activeSupplierIds = useMemo(
    () => new Set(suppliers.map((sup) => String(sup?._id || '')).filter(Boolean)),
    [suppliers]
  );

  const resolveOrderSupplierInfo = useCallback(
    (order) => {
      const rawSupplierId = order?.supplierId?._id || order?.supplierId || '';
      const name =
        order?.supplierId?.name || order?.supplierName || 'Chưa xác định nhà cung cấp';
      const explicitInactive =
        (order?.supplierStatus && order.supplierStatus !== 'active') ||
        (order?.supplierId?.status && order.supplierId.status !== 'active') ||
        order?.supplierId?.isActive === false;
      const missingFromActiveSuppliers =
        Boolean(rawSupplierId) && suppliersLoaded && !activeSupplierIds.has(String(rawSupplierId));
      return {
        name,
        isInactive: Boolean(explicitInactive || missingFromActiveSuppliers)
      };
    },
    [activeSupplierIds, suppliersLoaded]
  );

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { loadData(); }, [loadData]);

  const summary = useMemo(() => ({
    active: assets.filter((item) => item.status === 'active').length,
    maintenance: assets.filter((item) => item.status === 'maintenance' || item.status === 'broken').length,
    pending: requests.filter((item) => item.status === 'pending' || item.status === 'approved_l1').length,
    actionableRequests: requests.filter((item) => ['pending', 'approved_l1', 'approved_l2'].includes(item.status)).length,
    totalValue: assets.filter((item) => item.status !== 'liquidated').reduce((sum, item) => sum + Number(item.originalCost || 0), 0),
    locations: new Set(assets.map((item) => item.location).filter(Boolean)).size
  }), [assets, requests]);

  const requestColumns = useMemo(() => ([
    { key: 'normal', label: 'Bình thường', description: 'Có thể xử lý theo kế hoạch', tone: 'normal' },
    { key: 'urgent', label: 'Cần gấp', description: 'Ưu tiên xử lý sớm', tone: 'urgent' },
    { key: 'critical', label: 'Khẩn cấp', description: 'Cần quyết định ngay', tone: 'critical' }
  ].map((column) => {
    const items = requests.filter((request) => (request.urgency || 'normal') === column.key);
    const totalPages = Math.max(1, Math.ceil(items.length / 3));
    const page = Math.min(requestPages[column.key] || 1, totalPages);
    return { ...column, items: items.slice((page - 1) * 3, page * 3), total: items.length, page, totalPages };
  })), [requests, requestPages]);

  const changeRequestPage = (urgency, page) => {
    setRequestPages((current) => ({ ...current, [urgency]: page }));
  };

  const handleCreateAsset = async (event) => {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      let itemId = newAssetForm.itemId;
      if (!itemId) {
        const itemRes = await createProcurementItem({
          name: newAssetForm.name.trim(),
          category: newAssetForm.category,
          unit: 'cái',
          defaultUnitPrice: newAssetForm.originalCost
        });
        itemId = itemRes.data.data._id;
        // Lưu tạm itemId phòng khi createAsset lỗi và người dùng bấm lưu lại -> không sinh thêm ItemMaster mồ côi
        setNewAssetForm((prev) => ({ ...prev, itemId }));
      }
      await createAsset({ ...newAssetForm, itemId });
      setShowAssetModal(false);
      setNewAssetForm({ itemId: '', name: '', category: 'equipment', originalCost: 5000000, location: '', serialNumber: '' });
      feedback('success', 'Đã ghi nhận tài sản mới vào danh mục.');
      await loadData();
    } catch (err) {
      feedback('error', err.response?.data?.message || 'Không thể thêm tài sản.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleMaintenance = async (event) => {
    event.preventDefault();
    if (submitting || !selectedAsset) return;
    setSubmitting(true);
    try {
      await addAssetMaintenance(selectedAsset._id, maintenanceForm);
      setShowMaintenanceModal(false);
      setSelectedAsset(null);
      setMaintenanceForm({ description: '', cost: 0, contractor: '', note: '' });
      feedback('success', 'Đã lưu nhật ký bảo trì thiết bị.');
      await loadData();
    } catch (err) {
      feedback('error', err.response?.data?.message || 'Không thể ghi nhận bảo trì.');
    } finally {
      setSubmitting(false);
    }
  };

  const openLiquidateModal = (asset) => {
    if (submitting) return;
    setLiquidateModal({ open: true, assetId: asset._id, assetName: asset.name || '', reason: '' });
  };

  const handleConfirmLiquidate = async (event) => {
    event.preventDefault();
    if (submitting || !liquidateModal.assetId) return;
    if (!liquidateModal.reason.trim()) {
      feedback('error', 'Vui lòng nhập lý do thanh lý tài sản.');
      return;
    }
    setSubmitting(true);
    try {
      await liquidateAsset(liquidateModal.assetId, {
        liquidationValue: 0,
        reason: liquidateModal.reason.trim(),
        note: 'Thanh lý theo biên bản nhà trường'
      });
      setLiquidateModal({ open: false, assetId: '', assetName: '', reason: '' });
      feedback('success', 'Tài sản đã được chuyển sang trạng thái thanh lý.');
      await loadData();
    } catch (err) {
      feedback('error', err.response?.data?.message || 'Không thể thanh lý tài sản.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteAsset = async (asset) => {
    if (submitting) return;
    const confirmed = (await confirmAction(
      `Xác nhận xóa tài sản "${asset.name}"?\n\nLưu ý: Hệ thống chỉ cho phép xóa các tài sản nhập nhầm chưa gắn đơn đặt hàng và chưa có lịch sử bảo trì/thanh lý. Với tài sản đã đưa vào sử dụng, hãy chọn "Thanh lý".`
    ));
    if (!confirmed) return;
    setSubmitting(true);
    try {
      await deleteAsset(asset._id);
      feedback('success', `Đã xóa tài sản "${asset.name}".`);
      await loadData();
    } catch (err) {
      feedback('error', err.response?.data?.message || 'Không thể xóa tài sản này.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateRequest = async (event) => {
    event.preventDefault();
    if (submitting) return;
    if (!String(newRequestForm.reason || '').trim()) {
      feedback('error', 'Vui lòng nhập mục đích / lý do đề xuất mua sắm.');
      return;
    }
    for (let i = 0; i < (newRequestForm.items || []).length; i += 1) {
      const it = newRequestForm.items[i] || {};
      const qty = Number(it.quantity);
      const est = Number(it.estimatedPrice ?? 0);
      if (!String(it.itemName || '').trim()) {
        feedback('error', `Vui lòng nhập tên mặt hàng cần mua (dòng ${i + 1}).`);
        return;
      }
      if (!Number.isFinite(qty) || qty <= 0 || !Number.isInteger(qty)) {
        feedback('error', `Số lượng đề xuất phải là số nguyên dương lớn hơn 0 (tối thiểu 1).`);
        return;
      }
      if (!Number.isFinite(est) || est < 0) {
        feedback('error', 'Đơn giá dự kiến không được là số âm.');
        return;
      }
    }
    setSubmitting(true);
    try {
      const normalizedPayload = {
        ...newRequestForm,
        reason: String(newRequestForm.reason || '').trim(),
        items: newRequestForm.items.map((it) => ({
          ...it,
          itemName: String(it.itemName || '').trim(),
          unit: String(it.unit || 'cái').trim(),
          quantity: Number(it.quantity),
          estimatedPrice: Number(it.estimatedPrice || 0)
        }))
      };
      await createProcurementRequest(normalizedPayload);
      setShowRequestModal(false);
      setNewRequestForm({ reason: '', category: 'equipment', urgency: 'normal', items: [{ itemName: '', quantity: 1, unit: 'cái', estimatedPrice: 0 }] });
      feedback('success', 'Đề xuất đã được gửi để chờ phê duyệt.');
      await loadData();
    } catch (err) {
      feedback('error', err.response?.data?.message || 'Không thể gửi đề xuất mua sắm.');
    } finally {
      setSubmitting(false);
    }
  };

  const reviewRequest = (id, approved, reqReason = '') => {
    if (submitting) return;
    if (!approved) {
      setRejectModal({
        open: true,
        requestId: id,
        requestReason: reqReason,
        reason: 'Chưa phù hợp với nhu cầu hoặc ngân sách hiện tại.'
      });
      return;
    }
    setApproveModal({
      open: true,
      requestId: id,
      requestReason: reqReason,
      approvalNote: ''
    });
  };

  const handleConfirmApproveRequest = async (event) => {
    event.preventDefault();
    if (submitting || !approveModal.requestId) return;
    setSubmitting(true);
    try {
      const approvalNote = String(approveModal.approvalNote || '').trim();
      await approveProcurementRequest(approveModal.requestId, {
        level: isVicePrincipalUser ? 1 : 2,
        status: 'approved',
        approvalNote
      });
      setApproveModal({ open: false, requestId: '', requestReason: '', approvalNote: '' });
      feedback(
        'success',
        isVicePrincipalUser
          ? 'Đã duyệt chuyên môn Cấp 1 và chuyển Hiệu trưởng / Kế toán phê duyệt ngân sách.'
          : 'Đã phê duyệt đề xuất mua sắm và thông báo tới người đề xuất.'
      );
      await loadData();
    } catch (err) {
      feedback('error', err.response?.data?.message || 'Không thể xử lý đề xuất.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmRejectRequest = async (event) => {
    event.preventDefault();
    if (submitting || !rejectModal.requestId) return;
    const rejectionReason = rejectModal.reason.trim();
    if (!rejectionReason) {
      feedback('error', 'Vui lòng nhập lý do từ chối đề xuất.');
      return;
    }
    setSubmitting(true);
    try {
      await approveProcurementRequest(rejectModal.requestId, { status: 'rejected', rejectionReason });
      setRejectModal({ open: false, requestId: '', requestReason: '', reason: '' });
      feedback('success', 'Đã từ chối đề xuất mua sắm.');
      await loadData();
    } catch (err) {
      feedback('error', err.response?.data?.message || 'Không thể từ chối đề xuất.');
    } finally {
      setSubmitting(false);
    }
  };

  const openOrderModal = async (request) => {
    if (submitting) return;
    try {
      const supplierRes = await getProcurementSuppliers();
      const activeSuppliers = supplierRes.data.data || [];
      setSuppliers(activeSuppliers);
      setOrderDraft({
        requestId: request._id,
        requestReason: request.reason,
        supplierId: '',
        supplierName: '',
        expectedDelivery: dateInputValue(new Date(Date.now() + 7 * 86400000)),
        note: '',
        items: (request.items || []).map((item) => ({ itemId: item.itemId || '', itemName: item.itemName || '', quantity: Number(item.quantity || 1), unit: item.unit || 'cái', unitPrice: Number(item.estimatedPrice || 0) }))
      });
      setShowOrderModal(true);
    } catch (err) {
      feedback('error', err.response?.data?.message || 'Không thể tải nhà cung cấp để lập đơn hàng.');
    }
  };

  const handleCreateOrder = async (event) => {
    event.preventDefault();
    if (submitting || !orderDraft) return;
    setSubmitting(true);
    try {
      const selectedSupplier = suppliers.find((supplier) => supplier.name.trim().toLocaleLowerCase('vi-VN') === String(orderDraft.supplierName || '').trim().toLocaleLowerCase('vi-VN'));
      await createPurchaseOrder({ ...orderDraft, supplierId: selectedSupplier?._id || '' });
      setShowOrderModal(false);
      setOrderDraft(null);
      setActiveTab('orders');
      feedback('success', 'Đã tạo đơn đặt hàng và chuyển đề xuất sang trạng thái đã mua.');
      await loadData();
    } catch (err) {
      feedback('error', err.response?.data?.message || 'Không thể tạo đơn đặt hàng.');
    } finally {
      setSubmitting(false);
    }
  };

  const updateOrderStatus = async (order, status) => {
    if (submitting) return;
    const label = status === 'delivered' ? 'đã giao' : 'đã hủy';
    const confirmMsg = status === 'cancelled'
      ? `Xác nhận HỦY đơn đặt hàng "${order.orderCode || ''}"?\n\nLưu ý: Đề xuất mua sắm gốc sẽ tự động mở lại để bạn có thể đặt nhà cung cấp khác (không thể hủy nếu đơn đã thanh toán hoặc đã gắn chứng từ chi/tài sản).`
      : `Xác nhận đơn đặt hàng "${order.orderCode || ''}" đã được giao đầy đủ?`;
    if (!(await confirmAction(confirmMsg))) return;
    setSubmitting(true);
    try {
      await updatePurchaseOrderStatus(order._id, { status });
      feedback('success', `Đã cập nhật đơn hàng thành ${label}.`);
      await loadData();
    } catch (err) {
      feedback('error', err.response?.data?.message || 'Không thể cập nhật trạng thái đơn hàng.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateOrderDetails = async (event) => {
    event.preventDefault();
    if (submitting || !editingOrder) return;
    setSubmitting(true);
    try {
      await updatePurchaseOrderDetails(editingOrder._id, {
        expectedDelivery: editingOrder.expectedDelivery,
        note: editingOrder.note
      });
      setEditingOrder(null);
      feedback('success', 'Đã cập nhật ngày giao dự kiến.');
      await loadData();
    } catch (err) {
      feedback('error', err.response?.data?.message || 'Không thể cập nhật ngày giao.');
    } finally {
      setSubmitting(false);
    }
  };

  const tabs = canViewOrders
    ? [
        ['assets', 'Tài sản & thiết bị', 'classes', assets.length],
        ['requests', 'Đề xuất mua sắm', 'grid', summary.actionableRequests],
        ['orders', 'Đơn đặt hàng', 'money', orders.length]
      ]
    : isVicePrincipalUser
      ? [
          ['requests', 'Đề xuất & Vật tư lớp', 'grid', summary.pending],
          ['assets', 'Thiết bị & Bảo trì cơ sở', 'classes', assets.length]
        ]
      : [['requests', 'Đề xuất mua sắm của tôi', 'grid', requests.length]];

  const isChefRole = role === 'chef';
  return (
    <AppShell
      title={
        canViewOrders
          ? 'Cơ sở vật chất & Mua sắm'
          : isVicePrincipalUser
            ? 'Đề xuất & Vật tư lớp học'
            : isChefRole
              ? 'Đề xuất Mua sắm Thiết bị & Vật tư Bếp'
              : 'Đề xuất Mua sắm Học cụ & Vật tư Lớp'
      }
      subtitle={
        canViewOrders
          ? 'Quản lý tài sản, bảo trì, đề xuất và tiến độ mua sắm của nhà trường'
          : isVicePrincipalUser
            ? 'Tiếp nhận, duyệt chuyên môn Cấp 1 các đề xuất học cụ – vật tư lớp và theo dõi bảo trì thiết bị phân hiệu'
            : isChefRole
              ? 'Gửi đề xuất bổ sung dụng cụ chế biến, khay chia ăn, hộp lưu mẫu 24h và vật tư nhà bếp trình Ban Giám hiệu phê duyệt'
              : 'Gửi đề xuất bổ sung đồ dùng dạy học, đồ chơi, vật tư lớp và theo dõi kết quả duyệt từ Ban Giám hiệu'
      }
      actions={(
        <div className="toolbar-buttons">
          <button type="button" className="button button-soft-blue" onClick={loadData} disabled={loading || submitting}>
            <Icon name="refresh" size={16} /> Làm mới
          </button>
          {activeTab === 'requests' && canCreateRequests && (
            <button type="button" className="button button-emerald" onClick={() => setShowRequestModal(true)} disabled={submitting}>
              <Icon name="plus" size={17} /> Tạo đề xuất mua sắm mới
            </button>
          )}
          {activeTab === 'assets' && canCreateAssets && (
            <button type="button" className="button button-primary" onClick={() => setShowAssetModal(true)} disabled={submitting}>
              <Icon name="plus" size={16} /> Thêm tài sản
            </button>
          )}
        </div>
      )}
    >
      <section className="asset-console">
        {message && <div className={`asset-feedback ${message.type}`}><Icon name={message.type === 'success' ? 'check' : 'alertCircle'} size={17} /><span>{message.text}</span><button onClick={() => setMessage(null)}>×</button></div>}

        {loading && assets.length === 0 && requests.length === 0 && orders.length === 0 ? (
          <SkeletonState label="Đang tải danh mục cơ sở vật chất & đề xuất mua sắm..." cards={4} rows={4} />
        ) : canViewOrders ? (
          <>
            <section className="asset-overview">
              <div className="asset-overview-copy"><p className="card-kicker">TRUNG TÂM VẬN HÀNH</p><h2>Toàn cảnh tài sản nhà trường</h2><p>Theo dõi tài sản đang sử dụng, việc bảo trì và các đề xuất cần được xử lý kịp thời.</p><div><span><b>{summary.locations}</b> vị trí quản lý</span><i /> <span><b>{assets.length}</b> tài sản đã ghi nhận</span></div></div>
              <div className="asset-overview-status"><span className={summary.maintenance ? 'has-alert' : ''}><Icon name="settings" size={20} /><b>{summary.maintenance}</b><small>thiết bị cần theo dõi</small></span></div>
            </section>

            <section className="asset-metrics" aria-label="Tổng quan tài sản">
              <article><span className="metric-icon indigo"><Icon name="classes" size={19} /></span><div><small>TÀI SẢN ĐANG DÙNG</small><strong>{summary.active}</strong><em>đang hoạt động bình thường</em></div></article>
              <article><span className="metric-icon amber"><Icon name="settings" size={19} /></span><div><small>CẦN BẢO TRÌ</small><strong>{summary.maintenance}</strong><em>{summary.maintenance ? 'cần lên lịch xử lý' : 'chưa có việc cần xử lý'}</em></div></article>
              <article><span className="metric-icon purple"><Icon name="grid" size={19} /></span><div><small>ĐỀ XUẤT CẦN DUYỆT</small><strong>{summary.pending}</strong><em>đang chờ quyết định</em></div></article>
              <article><span className="metric-icon green"><Icon name="money" size={19} /></span><div><small>NGUYÊN GIÁ ĐANG QUẢN LÝ</small><strong>{money(summary.totalValue)}</strong><em>không gồm tài sản thanh lý</em></div></article>
            </section>

            <nav className="asset-tabs" aria-label="Các phân hệ cơ sở vật chất">
              {tabs.map(([key, label, icon, count]) => <button key={key} onClick={() => setActiveTab(key)} className={activeTab === key ? 'active' : ''}><Icon name={icon} size={17} /><span>{label}</span><b>{count}</b></button>)}
            </nav>
          </>
        ) : isVicePrincipalUser ? (
          <>
            <section className="asset-metrics" aria-label="Tổng quan vật tư & đề xuất chuyên môn" style={{ marginBottom: 14 }}>
              <article>
                <span className="metric-icon purple"><Icon name="grid" size={19} /></span>
                <div>
                  <small style={{ color: '#334155', fontWeight: 700 }}>ĐỀ XUẤT CHỜ XEM XÉT</small>
                  <strong>{requests.filter((r) => r.status === 'pending').length}</strong>
                  <em style={{ color: '#334155' }}>chờ duyệt chuyên môn Cấp 1</em>
                </div>
              </article>
              <article>
                <span className="metric-icon green"><Icon name="check" size={19} /></span>
                <div>
                  <small style={{ color: '#065f46', fontWeight: 700 }}>ĐÃ DUYỆT / ĐÃ TRANG BỊ</small>
                  <strong>{requests.filter((r) => ['approved_l1', 'approved_l2', 'purchased'].includes(r.status)).length}</strong>
                  <em style={{ color: '#334155' }}>đề xuất vật tư trong cơ sở</em>
                </div>
              </article>
              <article>
                <span className="metric-icon indigo"><Icon name="classes" size={19} /></span>
                <div>
                  <small style={{ color: '#334155', fontWeight: 700 }}>THIẾT BỊ ĐANG SỬ DỤNG</small>
                  <strong>{summary.active}</strong>
                  <em style={{ color: '#334155' }}>{summary.maintenance ? `${summary.maintenance} thiết bị cần bảo trì` : 'hoạt động ổn định'}</em>
                </div>
              </article>
            </section>

            <nav className="asset-tabs" aria-label="Phân hệ đề xuất và thiết bị cơ sở">
              {tabs.map(([key, label, icon, count]) => <button key={key} onClick={() => setActiveTab(key)} className={activeTab === key ? 'active' : ''}><Icon name={icon} size={17} /><span>{label}</span><b>{count}</b></button>)}
            </nav>
          </>
        ) : (
          <section className="asset-metrics" aria-label="Thống kê đề xuất của lớp" style={{ marginBottom: 14 }}>
            <article>
              <span className="metric-icon indigo"><Icon name="grid" size={19} /></span>
              <div>
                <small style={{ color: '#334155', fontWeight: 700 }}>TỔNG ĐỀ XUẤT ĐÃ GỬI</small>
                <strong>{requests.length}</strong>
                <em style={{ color: '#334155' }}>phiếu đề xuất của bạn</em>
              </div>
            </article>
            <article>
              <span className="metric-icon amber"><Icon name="clock" size={19} /></span>
              <div>
                <small style={{ color: '#92400e', fontWeight: 700 }}>ĐANG CHỜ PHÊ DUYỆT</small>
                <strong>{requests.filter((r) => ['pending', 'approved_l1'].includes(r.status)).length}</strong>
                <em style={{ color: '#334155' }}>Ban Giám hiệu đang xem xét</em>
              </div>
            </article>
            <article>
              <span className="metric-icon green"><Icon name="check" size={19} /></span>
              <div>
                <small style={{ color: '#065f46', fontWeight: 700 }}>ĐÃ DUYỆT / ĐÃ MUA</small>
                <strong>{requests.filter((r) => ['approved_l2', 'purchased'].includes(r.status)).length}</strong>
                <em style={{ color: '#334155' }}>được chấp thuận cấp phát</em>
              </div>
            </article>
          </section>
        )}

        {loading ? <section className="asset-panel asset-loading"><span className="loading-orb" /> Đang cập nhật dữ liệu vận hành...</section> : <>
          {activeTab === 'assets' && <section className="asset-panel">
            <div className="asset-panel-head"><div><p className="card-kicker">DANH MỤC TRUNG TÂM</p><h2>Tài sản & thiết bị</h2><p>Mỗi tài sản có vị trí sử dụng, trạng thái và nhật ký bảo trì riêng.</p></div><span className="history-count">{assets.length} tài sản</span></div>
            {assets.length ? <div className="asset-table-wrap"><table className="asset-table"><thead><tr><th>TÀI SẢN</th><th>VỊ TRÍ SỬ DỤNG</th>{!isVicePrincipalUser && <th>NGUYÊN GIÁ</th>}<th>TRẠNG THÁI</th><th>BẢO TRÌ</th><th>THAO TÁC</th></tr></thead><tbody>{assets.map((asset) => { const [label, tone] = assetStatus(asset.status); const canHardDelete = role === 'admin' && !asset.purchaseOrderId && !(asset.maintenanceHistory?.length > 0); const isArchivedLocation = asset.classroomStatus === 'archived' || asset.classroomId?.status === 'archived'; const isAssignedInactive = asset.assignedEmployeeStatus === 'resigned' || (asset.assignedTo?.status && asset.assignedTo.status !== 'active'); return <tr key={asset._id}><td><strong>{asset.name}</strong><small>{asset.serialNumber ? `S/N: ${asset.serialNumber}` : `Nhóm: ${asset.category || 'Chưa phân loại'}`}{asset.assignedToName ? ` · Phụ trách: ${asset.assignedToName}${isAssignedInactive ? ' (Đã nghỉ việc)' : ''}` : ''}</small></td><td><span className="asset-location">{asset.location || asset.classroomId?.name || 'Chưa xếp vị trí'}</span>{isArchivedLocation && <span style={historyTagStyle}>(Lớp đã lưu trữ)</span>}</td>{!isVicePrincipalUser && <td><b>{money(asset.originalCost)}</b></td>}<td><span className={`asset-badge ${tone}`}>{label}</span></td><td><span className="maintenance-count"><b>{asset.maintenanceHistory?.length || 0}</b> lần ghi nhận</span></td><td><div className="asset-row-actions">{canReportMaintenance && asset.status !== 'liquidated' ? <><button disabled={submitting} onClick={() => { setSelectedAsset(asset); setShowMaintenanceModal(true); }}>Bảo trì</button>{canLiquidateAssets && <button className="danger" disabled={submitting} onClick={() => openLiquidateModal(asset)}>Thanh lý</button>}{canHardDelete && <button className="danger" disabled={submitting} onClick={() => handleDeleteAsset(asset)}>Xóa</button>}</> : <span style={{ color: '#64748b', fontSize: 12 }}>Chỉ xem</span>}</div></td></tr>; })}</tbody></table></div> : <EmptyState icon="classes" title="Chưa có thiết bị nào trong danh mục" text="Danh mục thiết bị điều hòa, bàn ghế, đồ chơi, thiết bị bếp của trường sẽ hiển thị tại đây khi được Kế toán / Quản trị viên ghi nhận." action={canCreateAssets ? 'Thêm tài sản đầu tiên' : undefined} onAction={canCreateAssets ? () => setShowAssetModal(true) : undefined} />}
          </section>}

          {activeTab === 'requests' && <section className="asset-panel">
            <div className="asset-panel-head"><div><p className="card-kicker">QUY TRÌNH ĐỀ XUẤT &amp; CẤP PHÁT</p><h2>{isVicePrincipalUser ? 'Đề xuất học cụ & vật tư lớp' : 'Đề xuất cần xử lý'}</h2><p>{isVicePrincipalUser ? 'Xem xét nhu cầu học cụ – vật tư từ các lớp để duyệt chuyên môn Cấp 1 trước khi chuyển duyệt ngân sách.' : 'Ghi nhận nhu cầu, ước tính ngân sách và theo dõi trạng thái phê duyệt.'}</p></div><span className="history-count">{requests.length} đề xuất</span></div>
            {requests.length ? <div className="request-board">{requestColumns.map((column) => <section className={`request-column ${column.tone}`} key={column.key}><header><div><span className="request-column-dot" /><h3>{column.label}</h3></div><b>{column.total}</b><p>{column.description}</p></header><div className="request-column-list">{column.items.length ? column.items.map((request) => <RequestCard key={request._id} request={request} canReview={canReviewLevel2 || (canReviewLevel1 && request.status === 'pending')} isLevel1Only={canReviewLevel1} canCreateOrder={canManageOrders} submitting={submitting} onReview={reviewRequest} onCreateOrder={openOrderModal} />) : <div className="request-column-empty">Chưa có đề xuất</div>}</div>{column.totalPages > 1 && <nav className="request-column-pagination"><button type="button" disabled={column.page <= 1} onClick={() => changeRequestPage(column.key, column.page - 1)}>‹</button><span>{column.page}/{column.totalPages}</span><button type="button" disabled={column.page >= column.totalPages} onClick={() => changeRequestPage(column.key, column.page + 1)}>›</button></nav>}</section>)}</div> : <EmptyState icon="grid" title="Chưa có đề xuất vật tư / mua sắm" text={isChefRole ? 'Tổ bếp có thể gửi đề xuất mua sắm thiết bị, khay inox, dụng cụ lưu mẫu; Ban Giám hiệu sẽ phê duyệt tại đây.' : 'Giáo viên hoặc bộ phận có thể tạo đề xuất bổ sung đồ dùng lớp học; Ban Giám hiệu sẽ xem xét và phê duyệt tại đây.'} action={canCreateRequests ? 'Tạo đề xuất mới' : undefined} onAction={canCreateRequests ? () => setShowRequestModal(true) : undefined} />}
          </section>}

          {activeTab === 'orders' && canViewOrders && <section className="asset-panel">
            <div className="asset-panel-head"><div><p className="card-kicker">THEO DÕI MUA HÀNG</p><h2>Đơn đặt hàng</h2><p>Các đơn đã được tạo từ đề xuất mua sắm được phê duyệt.</p></div><span className="history-count">{orders.length} đơn hàng</span></div>
            {orders.length ? <div className="order-grid">{orders.map((order) => { const delivery = deliveryDateState(order.expectedDelivery); const supInfo = resolveOrderSupplierInfo(order); return <article key={order._id} className={`order-card ${delivery.invalid && order.status === 'ordered' ? 'has-invalid-date' : ''}`}><div><span className="order-icon"><Icon name="money" size={18} /></span><small>MÃ ĐƠN HÀNG</small><h3>{order.orderCode || `Đơn #${String(order._id).slice(-6).toUpperCase()}`}</h3><p>{supInfo.name}{supInfo.isInactive && <span style={historyTagStyle}>(Ngừng hợp tác)</span>}</p></div><span className={`asset-badge ${order.status === 'delivered' ? 'success' : order.status === 'cancelled' ? 'danger' : 'info'}`}>{order.status === 'ordered' ? 'Đã đặt' : order.status === 'delivered' ? 'Đã giao' : order.status === 'cancelled' ? 'Đã hủy' : 'Chờ đặt'}</span><dl><div><dt>Ngày lập</dt><dd>{formatVietnamDate(order.createdAt)}</dd></div><div><dt>Dự kiến giao</dt><dd className={delivery.invalid ? 'invalid-date' : ''}>{delivery.label}</dd></div><div><dt>Tổng giá trị</dt><dd>{money(order.totalAmount)}</dd></div></dl>{canManageOrders && order.status === 'ordered' && <div className="order-card-actions"><button className="button button-secondary" disabled={submitting} onClick={() => setEditingOrder({ ...order, expectedDelivery: delivery.invalid ? dateInputValue(new Date(Date.now() + 7 * 86400000)) : dateInputValue(new Date(order.expectedDelivery)) })}>Sửa ngày giao</button><button className="button order-cancel-button" disabled={submitting} onClick={() => updateOrderStatus(order, 'cancelled')}>Hủy đơn</button><button className="button button-primary" disabled={submitting} onClick={() => updateOrderStatus(order, 'delivered')}>Xác nhận đã giao</button></div>}</article>; })}</div> : <EmptyState icon="money" title="Chưa có đơn đặt hàng" text="Sau khi duyệt đề xuất, mở đề xuất đó và chọn “Tạo đơn đặt hàng” để chuyển sang bước mua hàng." />}
          </section>}
        </>}
      </section>

      {showAssetModal && (
        <Modal title="Ghi nhận tài sản mới" subtitle="Tạo hồ sơ để quản lý vị trí, giá trị và lịch sử sử dụng." onClose={() => { if (!submitting) setShowAssetModal(false); }}>
          <form className="asset-form" onSubmit={handleCreateAsset}>
            <Field label="Tên tài sản" hint="Ví dụ: Máy điều hòa Daikin 1.5 HP">
              <input value={newAssetForm.name} onChange={(e) => setNewAssetForm({ ...newAssetForm, name: e.target.value, itemId: '' })} required />
            </Field>
            <div className="asset-form-grid">
              <Field label="Phân loại">
                <select value={newAssetForm.category} onChange={(e) => setNewAssetForm({ ...newAssetForm, category: e.target.value, itemId: '' })}>
                  <option value="equipment">Thiết bị</option>
                  <option value="furniture">Nội thất</option>
                  <option value="toy">Đồ chơi</option>
                  <option value="it">Công nghệ</option>
                  <option value="stationery">Văn phòng phẩm</option>
                </select>
              </Field>
              <Field label="Vị trí sử dụng" hint="Ví dụ: Lớp MGL 5-6, Bếp, Phòng y tế">
                <input value={newAssetForm.location} onChange={(e) => setNewAssetForm({ ...newAssetForm, location: e.target.value })} required />
              </Field>
              <Field label="Nguyên giá (VNĐ)">
                <CurrencyInput min={0} value={newAssetForm.originalCost} onChange={(e) => setNewAssetForm({ ...newAssetForm, originalCost: Number(e.target.value || 0) })} required />
              </Field>
              <Field label="Số serial / mã nhận diện" hint="Không bắt buộc">
                <input value={newAssetForm.serialNumber} onChange={(e) => setNewAssetForm({ ...newAssetForm, serialNumber: e.target.value })} />
              </Field>
            </div>
            <ModalActions onCancel={() => setShowAssetModal(false)} submitting={submitting} submit="Lưu tài sản" />
          </form>
        </Modal>
      )}

      {showMaintenanceModal && selectedAsset && (
        <Modal title="Ghi nhận bảo trì" subtitle={`${selectedAsset.name} · ${selectedAsset.location || 'Chưa xếp vị trí'}`} onClose={() => { if (!submitting) setShowMaintenanceModal(false); }}>
          <form className="asset-form" onSubmit={handleMaintenance}>
            <Field label="Nội dung bảo trì / sửa chữa" hint="Nêu rõ lỗi, hạng mục đã xử lý hoặc công việc cần thực hiện">
              <textarea rows="3" value={maintenanceForm.description} onChange={(e) => setMaintenanceForm({ ...maintenanceForm, description: e.target.value })} required />
            </Field>
            <div className="asset-form-grid">
              <Field label="Chi phí (VNĐ)"><CurrencyInput min={0} value={maintenanceForm.cost} onChange={(e) => setMaintenanceForm({ ...maintenanceForm, cost: Number(e.target.value || 0) })} /></Field>
              <Field label="Đơn vị thực hiện" hint="Tên nhà cung cấp / người sửa chữa"><input value={maintenanceForm.contractor} onChange={(e) => setMaintenanceForm({ ...maintenanceForm, contractor: e.target.value })} /></Field>
            </div>
            <Field label="Ghi chú" hint="Không bắt buộc"><input value={maintenanceForm.note} onChange={(e) => setMaintenanceForm({ ...maintenanceForm, note: e.target.value })} /></Field>
            <ModalActions onCancel={() => setShowMaintenanceModal(false)} submitting={submitting} submit="Lưu nhật ký" />
          </form>
        </Modal>
      )}

      {showRequestModal && canCreateRequests && (
        <Modal title="Tạo đề xuất mua sắm" subtitle="Nêu rõ nhu cầu để người duyệt có đủ thông tin quyết định." onClose={() => { if (!submitting) setShowRequestModal(false); }}>
          <form className="asset-form" onSubmit={handleCreateRequest}>
            <Field label="Mục đích / lý do mua sắm" hint={isChefRole ? 'Ví dụ: Bổ sung khay inox 5 ngăn & lọ thủy tinh lưu mẫu thức ăn 24h' : 'Ví dụ: Bổ sung ghế ngồi cho lớp MGL 5-6'}><input value={newRequestForm.reason} onChange={(e) => setNewRequestForm({ ...newRequestForm, reason: e.target.value })} required /></Field>
            <div className="asset-form-grid">
              <Field label="Mức độ xử lý">
                <select value={newRequestForm.urgency} onChange={(e) => setNewRequestForm({ ...newRequestForm, urgency: e.target.value })}>
                  <option value="normal">Bình thường</option><option value="urgent">Cần gấp</option><option value="critical">Khẩn cấp</option>
                </select>
              </Field>
              <Field label="Nhóm mua sắm">
                <select value={newRequestForm.category} onChange={(e) => setNewRequestForm({ ...newRequestForm, category: e.target.value })}>
                  <option value="equipment">Thiết bị</option>
                  <option value="furniture">Nội thất</option>
                  <option value="toy">Đồ chơi &amp; Học cụ</option>
                  <option value="stationery">Văn phòng phẩm</option>
                  <option value="food">Thực phẩm &amp; Vật tư bếp</option>
                  <option value="it">Công nghệ</option>
                </select>
              </Field>
            </div>
            <div className="asset-form-grid">
              <Field label="Mặt hàng cần mua" hint="Tên mặt hàng hoặc thiết bị"><input value={newRequestForm.items[0].itemName} onChange={(e) => setNewRequestForm({ ...newRequestForm, items: [{ ...newRequestForm.items[0], itemName: e.target.value }] })} required /></Field>
              <Field label="Số lượng"><input type="number" min="1" step="1" value={newRequestForm.items[0].quantity} onChange={(e) => setNewRequestForm({ ...newRequestForm, items: [{ ...newRequestForm.items[0], quantity: e.target.value }] })} required /></Field>
              <Field label="Đơn vị tính"><input value={newRequestForm.items[0].unit} onChange={(e) => setNewRequestForm({ ...newRequestForm, items: [{ ...newRequestForm.items[0], unit: e.target.value }] })} required /></Field>
              <Field label="Đơn giá dự kiến (VNĐ)"><CurrencyInput min={0} value={newRequestForm.items[0].estimatedPrice} onChange={(e) => setNewRequestForm({ ...newRequestForm, items: [{ ...newRequestForm.items[0], estimatedPrice: e.target.value }] })} /></Field>
            </div>
            <div className="order-total-preview">
              <span>Tổng dự toán đề xuất</span>
              <strong>{money(Number(newRequestForm.items[0].quantity || 0) * Number(newRequestForm.items[0].estimatedPrice || 0))}</strong>
            </div>
            <ModalActions onCancel={() => setShowRequestModal(false)} submitting={submitting} submit="Gửi đề xuất" />
          </form>
        </Modal>
      )}

      {showOrderModal && orderDraft && (
        <Modal title="Tạo đơn đặt hàng" subtitle={`Đề xuất: ${orderDraft.requestReason}. Xác nhận này ghi nhận nhà trường đã đặt mua với nhà cung cấp.`} onClose={() => { if (!submitting) { setShowOrderModal(false); setOrderDraft(null); } }}>
          <form className="asset-form" onSubmit={handleCreateOrder}>
            <Field label="Nhà cung cấp" hint="Chọn gợi ý đã lưu hoặc nhập trực tiếp tên nhà cung cấp mới">
              <input list="procurement-suppliers" value={orderDraft.supplierName} onChange={(event) => setOrderDraft({ ...orderDraft, supplierName: event.target.value })} placeholder="Ví dụ: Công ty Thiết bị Mầm Non An Phát" maxLength="160" required />
              <datalist id="procurement-suppliers">{suppliers.map((supplier) => <option key={supplier._id} value={supplier.name}>{supplier.phone ? `${supplier.code || ''} · ${supplier.phone}` : ''}</option>)}</datalist>
            </Field>
            <div className="asset-form-grid">
              <Field label="Ngày dự kiến giao" hint="Không được trước hôm nay hoặc quá 2 năm"><DatePickerInput min={dateInputValue()} value={orderDraft.expectedDelivery} onChange={(event) => setOrderDraft({ ...orderDraft, expectedDelivery: event.target.value })} required /></Field>
              <Field label="Ghi chú đặt hàng" hint="Không bắt buộc"><input value={orderDraft.note} maxLength="500" onChange={(event) => setOrderDraft({ ...orderDraft, note: event.target.value })} placeholder="Ví dụ: Giao trong giờ hành chính" /></Field>
            </div>
            <div className="asset-order-items">
              <strong>Hạng mục đặt hàng</strong>
              {orderDraft.items.map((item, index) => (
                <div className="asset-form-grid" key={`${item.itemName}-${index}`}>
                  <Field label="Mặt hàng"><input value={item.itemName} onChange={(event) => setOrderDraft({ ...orderDraft, items: orderDraft.items.map((entry, itemIndex) => itemIndex === index ? { ...entry, itemName: event.target.value } : entry) })} required /></Field>
                  <Field label="Số lượng"><input type="number" min="1" max="100000" step="1" value={item.quantity} onChange={(event) => setOrderDraft({ ...orderDraft, items: orderDraft.items.map((entry, itemIndex) => itemIndex === index ? { ...entry, quantity: Number(event.target.value) } : entry) })} required /></Field>
                  <Field label="Đơn giá chốt (VNĐ)"><CurrencyInput min={0} max={100000000000} value={item.unitPrice} onChange={(event) => setOrderDraft({ ...orderDraft, items: orderDraft.items.map((entry, itemIndex) => itemIndex === index ? { ...entry, unitPrice: Number(event.target.value || 0) } : entry) })} required /></Field>
                </div>
              ))}
            </div>
            <div className="order-total-preview"><span>Tổng giá trị đơn hàng</span><strong>{money(orderDraft.items.reduce((sum, item) => sum + Number(item.quantity || 0) * Number(item.unitPrice || 0), 0))}</strong></div>
            <ModalActions onCancel={() => { setShowOrderModal(false); setOrderDraft(null); }} submitting={submitting} submit="Xác nhận đã đặt hàng" />
          </form>
        </Modal>
      )}

      {editingOrder && (
        <Modal title="Cập nhật ngày giao" subtitle={`${editingOrder.orderCode} · ${editingOrder.supplierName}`} onClose={() => { if (!submitting) setEditingOrder(null); }}>
          <form className="asset-form" onSubmit={handleUpdateOrderDetails}>
            <Field label="Ngày dự kiến giao" hint="Dùng để nhà trường theo dõi đơn đang chờ"><DatePickerInput min={dateInputValue()} value={editingOrder.expectedDelivery} onChange={(event) => setEditingOrder({ ...editingOrder, expectedDelivery: event.target.value })} required /></Field>
            <Field label="Ghi chú" hint="Không bắt buộc"><textarea rows="3" maxLength="500" value={editingOrder.note || ''} onChange={(event) => setEditingOrder({ ...editingOrder, note: event.target.value })} /></Field>
            <ModalActions onCancel={() => setEditingOrder(null)} submitting={submitting} submit="Lưu ngày giao" />
          </form>
        </Modal>
      )}

      {liquidateModal.open && (
        <Modal
          title="Xác nhận thanh lý tài sản"
          subtitle={`Tài sản: ${liquidateModal.assetName || 'Thiết bị nhà trường'}. Thao tác này không thể hoàn tác.`}
          onClose={() => {
            if (!submitting) setLiquidateModal({ open: false, assetId: '', assetName: '', reason: '' });
          }}
        >
          <form className="asset-form" onSubmit={handleConfirmLiquidate}>
            <Field label="Lý do thanh lý tài sản *" hint="Ví dụ: Thiết bị hư hỏng nặng không thể sửa chữa theo biên bản kiểm kê">
              <textarea
                rows="3"
                maxLength="500"
                value={liquidateModal.reason}
                onChange={(e) => setLiquidateModal((prev) => ({ ...prev, reason: e.target.value }))}
                placeholder="Nhập lý do thanh lý tài sản..."
                required
              />
            </Field>
            <div className="asset-modal-actions">
              <button
                type="button"
                className="button button-secondary"
                disabled={submitting}
                onClick={() => setLiquidateModal({ open: false, assetId: '', assetName: '', reason: '' })}
              >
                Hủy bỏ
              </button>
              <button type="submit" className="button button-danger" disabled={submitting}>
                {submitting ? 'Đang xử lý...' : 'Xác nhận thanh lý'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {approveModal.open && (
        <Modal
          title={isVicePrincipalUser ? 'Duyệt chuyên môn đề xuất vật tư (Cấp 1)' : 'Phê duyệt đề xuất mua sắm'}
          subtitle={approveModal.requestReason ? `Đề xuất: ${approveModal.requestReason}` : 'Xác nhận phê duyệt và chuyển sang bước tiếp theo.'}
          onClose={() => {
            if (!submitting) setApproveModal({ open: false, requestId: '', requestReason: '', approvalNote: '' });
          }}
        >
          <form className="asset-form" onSubmit={handleConfirmApproveRequest}>
            <Field label="Ghi chú phê duyệt (gửi tới người đề xuất & Kế toán)" hint="Không bắt buộc — ví dụ: Đồng ý trang bị cho lớp Mầm 1, chuyển Kế toán giải ngân">
              <textarea
                rows="3"
                maxLength="500"
                value={approveModal.approvalNote}
                onChange={(e) => setApproveModal((prev) => ({ ...prev, approvalNote: e.target.value }))}
                placeholder="Nhập ý kiến chỉ đạo hoặc ghi chú phê duyệt của Ban Giám hiệu..."
              />
            </Field>
            <div className="asset-modal-actions">
              <button
                type="button"
                className="button button-secondary"
                disabled={submitting}
                onClick={() => setApproveModal({ open: false, requestId: '', requestReason: '', approvalNote: '' })}
              >
                Quay lại
              </button>
              <button type="submit" className="button button-primary" disabled={submitting}>
                {submitting ? 'Đang phê duyệt...' : 'Xác nhận phê duyệt'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {rejectModal.open && (
        <Modal
          title="Từ chối đề xuất mua sắm"
          subtitle={rejectModal.requestReason ? `Đề xuất: ${rejectModal.requestReason}` : 'Nhập lý do từ chối để bộ phận đề xuất nắm rõ.'}
          onClose={() => {
            if (!submitting) setRejectModal({ open: false, requestId: '', requestReason: '', reason: '' });
          }}
        >
          <form className="asset-form" onSubmit={handleConfirmRejectRequest}>
            <Field label="Lý do từ chối đề xuất *" hint="Thông tin này sẽ hiển thị cho người lập đề xuất">
              <textarea
                rows="3"
                maxLength="500"
                value={rejectModal.reason}
                onChange={(e) => setRejectModal((prev) => ({ ...prev, reason: e.target.value }))}
                placeholder="Nhập lý do từ chối đề xuất mua sắm..."
                required
              />
            </Field>
            <div className="asset-modal-actions">
              <button
                type="button"
                className="button button-secondary"
                disabled={submitting}
                onClick={() => setRejectModal({ open: false, requestId: '', requestReason: '', reason: '' })}
              >
                Quay lại
              </button>
              <button type="submit" className="button button-danger" disabled={submitting}>
                {submitting ? 'Đang lưu...' : 'Xác nhận từ chối'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </AppShell>
  );
}

function EmptyState({ icon, title, text, action, onAction }) {
  return <div className="asset-empty"><span><Icon name={icon} size={26} /></span><h3>{title}</h3><p>{text}</p>{action && <button type="button" className="button button-emerald" onClick={onAction}><Icon name="plus" size={16} /> {action}</button>}</div>;
}

function RequestCard({ request, canReview, isLevel1Only = false, canCreateOrder, submitting, onReview, onCreateOrder }) {
  const [label, tone] = requestStatus(request.status);
  const estimate = request.items?.reduce((sum, item) => sum + Number(item.quantity || 0) * Number(item.estimatedPrice || 0), 0);
  const requesterLabel =
    request.requesterId?.profile?.fullName ||
    request.requesterName ||
    'Nhân sự đã lưu trữ';
  const isRequesterInactive =
    request.requesterStatus === 'resigned' ||
    (request.requesterId?.status && request.requesterId.status !== 'active');

  return (
    <article className="request-card">
      <div className="request-card-main">
        <span className={`asset-badge ${tone}`}>{label}</span>
        <h3>{request.reason}</h3>
        {request.items?.length ? (
          <ul style={{ margin: '6px 0 8px', paddingLeft: 16, display: 'grid', gap: 4, fontSize: 13, color: '#334155' }}>
            {request.items.map((item, idx) => {
              const unit = String(item.unit || '').trim() || 'sản phẩm';
              return (
                <li key={`${item.itemName || 'item'}-${idx}`}>
                  <strong>{item.itemName || 'Mặt hàng'}</strong> × {item.quantity || 0} {unit} ·{' '}
                  <span style={{ color: '#0f172a', fontWeight: 600 }}>Đơn giá: {money(item.estimatedPrice || 0)}</span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p>Chưa có hạng mục</p>
        )}
        <small>
          Người đề xuất: <b>{requesterLabel}</b>
          {isRequesterInactive && <span style={historyTagStyle}>(Đã nghỉ việc)</span>}
        </small>
        <small>Lập ngày {formatVietnamDate(request.createdAt)}</small>
        {(request.approverLevel2Name || request.approverLevel1Name) && (
          <small style={{ color: '#065f46', marginTop: 2 }}>
            Người phê duyệt: <b>{request.approverLevel2Name || request.approverLevel1Name}</b>
            {(request.approverLevel2At || request.approverLevel1At)
              ? ` · ${formatVietnamDate(request.approverLevel2At || request.approverLevel1At)}`
              : ''}
          </small>
        )}
        {request.approvalNote && (
          <small style={{ color: '#0f766e', background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 6, padding: '4px 8px', marginTop: 4 }}>
            Ghi chú duyệt: <b>{request.approvalNote}</b>
          </small>
        )}
        {request.status === 'rejected' && request.rejectionReason && (
          <small style={{ color: '#991b1b', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 6, padding: '4px 8px', marginTop: 4 }}>
            Lý do từ chối: <b>{request.rejectionReason}</b>
          </small>
        )}
      </div>
      <div className="request-card-side">
        <span>ƯỚC TÍNH</span>
        <strong>{money(request.totalEstimatedCost || estimate)}</strong>
        {['pending', 'approved_l1'].includes(request.status) && (canReview ? (
          <div>
            <button className="button button-primary" disabled={submitting} onClick={() => onReview(request._id, true, request.reason)}>
              {isLevel1Only ? 'Duyệt Cấp 1' : 'Phê duyệt'}
            </button>
            <button className="button button-secondary" disabled={submitting} onClick={() => onReview(request._id, false, request.reason)}>Từ chối</button>
          </div>
        ) : (
          <small className="request-waiting-note">
            {request.status === 'approved_l1' ? 'Chờ duyệt ngân sách (Cấp 2)' : 'Chờ phê duyệt'}
          </small>
        ))}
        {request.status === 'approved_l2' && canCreateOrder && <button className="button button-primary" disabled={submitting} onClick={() => onCreateOrder(request)}><Icon name="money" size={14} />Tạo đơn</button>}
        {request.status === 'approved_l2' && !canCreateOrder && <small className="request-waiting-note">Chờ lập đơn hàng</small>}
      </div>
    </article>
  );
}

function Field({ label, hint, children }) {
  return <label className="asset-field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}

function Modal({ title, subtitle, onClose, children }) {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const handleKey = (e) => {
      if (e.key === 'Escape') onCloseRef.current?.();
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('keydown', handleKey);
    };
  }, []);

  return createPortal(
    <div
      className="modal-backdrop asset-modal-backdrop"
      role="presentation"
    >
      <section className="asset-modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
          <div>
            <p className="card-kicker" style={{ color: '#1B6B32', fontWeight: 800 }}>ĐỀ XUẤT &amp; VẬT TƯ</p>
            <h2 style={{ fontSize: '20px', color: '#0f172a' }}>{title}</h2>
            <p style={{ fontSize: '14.5px', color: '#334155' }}>{subtitle}</p>
          </div>
          {onClose && (
            <button type="button" className="button button-secondary modal-close-btn" aria-label="Đóng" onClick={onClose}>
              <Icon name="close" size={18} />
            </button>
          )}
        </header>
        {children}
      </section>
    </div>,
    document.body
  );
}

function ModalActions({ onCancel, submitting, submit }) {
  return (
    <div className="asset-modal-actions">
      <button type="button" className="button button-secondary" disabled={submitting} onClick={onCancel}>Hủy bỏ</button>
      <button type="submit" className="button button-emerald" disabled={submitting}>{submitting ? 'Đang gửi...' : submit}</button>
    </div>
  );
}
