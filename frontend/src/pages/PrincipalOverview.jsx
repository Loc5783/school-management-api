import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import AppShell from '../components/AppShell';
import Icon from '../components/Icon';
import { getExecutiveSummary } from '../api/reports';
import { getSchoolCampuses } from '../api/multiSchool';
import { getStoredTenant, getStoredUser } from '../utils/storage';
import { isVicePrincipal } from '../utils/roleWorkspaceConfig';
import { isRouteAllowedByTenant, isTenantModuleEnabled, syncStoredTenantModules } from '../utils/tenantModules';
import { buildCampusOptions } from '../utils/preschoolOptions';
import './PrincipalOverview.css';

const formatMoney = (value) =>
  `${new Intl.NumberFormat('vi-VN').format(Math.round(Number(value) || 0))} đ`;

const formatCompactMoney = (value) => {
  const num = Number(value) || 0;
  const abs = Math.abs(num);
  const sign = num < 0 ? '-' : '';
  if (abs >= 1_000_000_000) return `${sign}${(abs / 1_000_000_000).toFixed(2)} tỷ`;
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(1)} tr`;
  if (abs >= 1_000) return `${sign}${Math.round(abs / 1_000)}k`;
  return `${num} đ`;
};

const formatDateVi = (value) => {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString('vi-VN');
};

const currentMonthValue = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit'
  }).format(new Date());

const LEAVE_TYPE_LABELS = {
  annual: 'Nghỉ phép năm',
  sick: 'Nghỉ ốm',
  unpaid: 'Nghỉ không lương',
  maternity: 'Nghỉ thai sản',
  personal: 'Việc riêng',
  compensatory: 'Nghỉ bù'
};

/**
 * Trung tâm Báo cáo & Điều hành Ban Giám hiệu (`/principal`).
 *
 * Tự động phân tách thành 2 giao diện thực tế theo chức danh đăng nhập:
 * 1. HIỆU TRƯỞNG (`principal`):
 *    - Tập trung 5 nhóm Báo cáo Toàn trường (Tài chính Thu–Chi–Công nợ, Sĩ số & Chuyên cần,
 *      Nhân sự & Quỹ lương, An toàn Bán trú 24h, Phản hồi Phụ huynh & An ninh cổng)
 *    - Hàng đợi Phê duyệt chốt cuối (Bảng lương tháng, Hoàn học phí, Đề nghị chi vận hành, Nghỉ phép).
 * 2. PHÓ HIỆU TRƯỞNG (`vice_principal`):
 *    - Tập trung Điều hành Chuyên môn & Bán trú hàng ngày (Điểm danh từng lớp, Sổ chăm sóc bé,
 *      Thực đơn – Suất ăn – Lưu mẫu 24h – Trẻ dị ứng, Duyệt đơn nghỉ phép GV & Phản hồi phụ huynh).
 *    - Ẩn hoàn toàn Sổ quỹ thu-chi và Bảng lương tổng của Hiệu trưởng.
 */
export default function PrincipalOverview() {
  const storedUser = getStoredUser();
  const [tenant, setTenant] = useState(() => getStoredTenant());
  const initialIsVP = isVicePrincipal(storedUser);

  const [selectedMonth, setSelectedMonth] = useState(currentMonthValue);
  const [selectedCampus, setSelectedCampus] = useState('all');
  const [campusesList, setCampusesList] = useState([]);
  const [summaryData, setSummaryData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Chế độ xem nhanh của Hiệu trưởng (Toàn cảnh báo cáo | Tài chính từng lớp | Sĩ số & Bán trú các lớp)
  const [principalView, setPrincipalView] = useState('all');
  // Bộ lọc lớp nhanh cho Phó Hiệu trưởng
  const [vpClassFilter, setVpClassFilter] = useState('all');

  useEffect(() => {
    const syncTenant = () => setTenant(getStoredTenant());
    window.addEventListener('tenant-updated', syncTenant);
    window.addEventListener('storage', syncTenant);
    return () => {
      window.removeEventListener('tenant-updated', syncTenant);
      window.removeEventListener('storage', syncTenant);
    };
  }, []);

  useEffect(() => {
    let alive = true;
    getSchoolCampuses()
      .then((res) => {
        if (!alive) return;
        if (res.data?.data?.school) {
          syncStoredTenantModules(res.data.data.school);
        }
        setCampusesList(res.data?.data?.campuses || []);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const fetchSummary = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = {
        month: selectedMonth,
        ...(selectedCampus !== 'all' ? { campus: selectedCampus } : {})
      };
      const res = await getExecutiveSummary(params);
      setSummaryData(res.data?.data || null);
    } catch (err) {
      setError(
        err.response?.data?.message ||
          'Không thể tải dữ liệu tổng hợp. Vui lòng bấm Làm mới để thử lại.'
      );
    } finally {
      setLoading(false);
    }
  }, [selectedMonth, selectedCampus]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchSummary();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [fetchSummary]);

  const campusPills = useMemo(() => {
    const serverCampuses = Array.isArray(summaryData?.campuses) ? summaryData.campuses : [];
    const fallbackNames = buildCampusOptions(tenant, campusesList);
    const map = new Map();
    serverCampuses.forEach((cp) => {
      const name = String(cp?.name || '').trim();
      if (name) {
        map.set(name.toLowerCase(), {
          name,
          classCount: typeof cp.classCount === 'number' ? cp.classCount : null
        });
      }
    });
    fallbackNames.forEach((rawName) => {
      const name = String(rawName || '').trim();
      if (name && !map.has(name.toLowerCase())) {
        map.set(name.toLowerCase(), { name, classCount: null });
      }
    });
    return [...map.values()];
  }, [summaryData, tenant, campusesList]);

  const totalClassesAllCampuses =
    summaryData?.totalClassroomsAllCampuses ??
    campusPills.reduce((sum, cp) => sum + (cp.classCount || 0), 0);

  const isVPMode = summaryData
    ? summaryData.workspaceMode === 'vice_principal'
    : initialIsVP;

  const pageTitle = isVPMode
    ? 'Điều hành Chuyên môn & Bán trú'
    : 'Điều hành & Phê duyệt';

  const pageSubtitle = isVPMode
    ? 'Giám sát điểm danh, sổ chăm sóc, thực đơn lưu mẫu 24h và phản hồi phụ huynh.'
    : 'Tổng hợp Thu – Chi, Sĩ số chuyên cần, Quỹ lương, Bán trú và hồ sơ chờ phê duyệt.';

  return (
    <AppShell
      title={pageTitle}
      subtitle={pageSubtitle}
      actions={
        <div className="bgh-header-actions">
          {!isVPMode && (
            <label className="bgh-month-picker" title="Chọn tháng xem báo cáo tài chính & quỹ lương">
              <span>Kỳ báo cáo:</span>
              <input
                type="month"
                value={selectedMonth}
                onChange={(e) => {
                  if (e.target.value) setSelectedMonth(e.target.value);
                }}
              />
            </label>
          )}
          {!isVPMode && (
            <button
              type="button"
              data-no-progress="true"
              className="button button-secondary"
              onClick={() => window.print()}
            >
              <Icon name="fileText" size={16} /> In báo cáo
            </button>
          )}
          <button
            type="button"
            className="button button-primary"
            onClick={fetchSummary}
            disabled={loading}
            aria-busy={loading}
          >
            <Icon name="refresh" size={16} />
            <span>{loading ? 'Đang tải...' : 'Làm mới'}</span>
          </button>
        </div>
      }
    >
      {error && (
        <div className="bgh-error-banner" role="alert">
          <Icon name="alertCircle" size={18} />
          <span>{error}</span>
          <button type="button" className="button button-secondary" onClick={fetchSummary}>
            Thử lại
          </button>
        </div>
      )}

      {campusPills.length > 0 && (
        <div
          role="region"
          aria-label="Lọc dữ liệu theo phân hiệu"
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            padding: '10px 16px',
            marginBottom: 14,
            borderRadius: 12,
            background: 'linear-gradient(135deg, #F6FDE9 0%, #FFFDF6 100%)',
            border: '1px solid #CFE8B4'
          }}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                fontSize: 13.5,
                fontWeight: 800,
                color: '#14532D',
                marginRight: 2
              }}
            >
              <Icon name="building" size={15} />
              <span>Phân hiệu:</span>
            </span>
            <button
              type="button"
              data-no-progress="true"
              onClick={() => setSelectedCampus('all')}
              style={{
                padding: '6px 13px',
                borderRadius: 999,
                fontSize: 13,
                fontWeight: 700,
                cursor: 'pointer',
                border: selectedCampus === 'all' ? '1.5px solid #1B6B32' : '1px solid #CBD5E1',
                background: selectedCampus === 'all' ? '#237B3D' : '#FFFFFF',
                color: selectedCampus === 'all' ? '#FFFFFF' : '#1E293B'
              }}
            >
              Toàn trường{totalClassesAllCampuses > 0 ? ` (${totalClassesAllCampuses} lớp)` : ''}
            </button>
            {campusPills.map((cp) => {
              const isActive =
                selectedCampus !== 'all' &&
                selectedCampus.toLowerCase() === cp.name.toLowerCase();
              return (
                <button
                  key={cp.name}
                  type="button"
                  data-no-progress="true"
                  onClick={() => setSelectedCampus(isActive ? 'all' : cp.name)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    padding: '6px 13px',
                    borderRadius: 999,
                    fontSize: 13,
                    fontWeight: 700,
                    cursor: 'pointer',
                    border: isActive ? '1.5px solid #1B6B32' : '1px solid #CBD5E1',
                    background: isActive ? '#237B3D' : '#FFFFFF',
                    color: isActive ? '#FFFFFF' : '#1E293B'
                  }}
                >
                  <Icon name="mapPin" size={13} />
                  <span>
                    {cp.name}
                    {cp.classCount !== null ? ` (${cp.classCount})` : ''}
                  </span>
                </button>
              );
            })}
          </div>
          {storedUser?.role === 'admin' && (
            <Link
              to="/campuses"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                fontSize: 13,
                fontWeight: 800,
                color: '#14532D',
                textDecoration: 'none',
                padding: '6px 12px',
                borderRadius: 9,
                background: '#EBF8DA',
                border: '1px solid #A8DB6A',
                whiteSpace: 'nowrap'
              }}
            >
              <Icon name="settings" size={14} />
              <span>Quản lý Phân hiệu</span>
            </Link>
          )}
        </div>
      )}

      {loading && !summaryData ? (
        <div className="bgh-loading-box content-card">
          <span className="loading-orb" />
          <span>
            {isVPMode
              ? 'Đang tổng hợp điểm danh lớp học, sổ chăm sóc bé và bếp ăn bán trú hôm nay...'
              : 'Đang tổng hợp báo cáo toàn trường và danh sách phê duyệt...'}
          </span>
        </div>
      ) : summaryData ? (
        isVPMode ? (
          <VicePrincipalOperationsWorkspace
            data={summaryData}
            classFilter={vpClassFilter}
            setClassFilter={setVpClassFilter}
            tenant={tenant}
          />
        ) : (
          <ExecutivePrincipalReportWorkspace
            data={summaryData}
            activeView={principalView}
            setActiveView={setPrincipalView}
            tenant={tenant}
          />
        )
      ) : null}
    </AppShell>
  );
}

/* ============================================================================
   1. GIAO DIỆN HIỆU TRƯỞNG: BÁO CÁO TOÀN TRƯỜNG & PHÊ DUYỆT CHỐT CUỐI
   ============================================================================ */
function ExecutivePrincipalReportWorkspace({ data, activeView, setActiveView, tenant }) {
  const hasFinance = isTenantModuleEnabled('finance', tenant);
  const hasHr = isTenantModuleEnabled('hr', tenant);
  const hasNutrition = isTenantModuleEnabled('nutrition', tenant);
  const hasFeedback = isTenantModuleEnabled('feedback', tenant);
  const hasPickups = isTenantModuleEnabled('pickups', tenant);
  const hasGuard = isTenantModuleEnabled('guard', tenant);
  const hasStudents = isTenantModuleEnabled('students', tenant);

  const fin = data.finance || {};
  const cash = fin.cashflow || {};
  const stu = data.studentsAndAttendance || {};
  const hr = data.hrAndPayroll || {};
  const payroll = hr.payroll || {};
  const kit = data.boardingAndKitchen || {};
  const app = data.approvalsAndAlerts || {};
  const approvals = (app.executiveApprovals || []).filter((item) =>
    isRouteAllowedByTenant(item.to, tenant)
  );
  const effectiveView = !hasFinance && activeView === 'finance-classes' ? 'all' : activeView;
  const showParentSecurityCard = hasFeedback || hasPickups || hasGuard;

  const totalPendingApprovals = approvals.reduce((s, item) => s + (Number(item.count) || 0), 0);

  // Thang đo biểu đồ thanh ngang Tài chính tháng
  const maxFinanceBar = Math.max(
    1,
    Number(fin.totalBilled) || 0,
    Number(fin.totalCollected) || 0,
    Number(cash.totalOutflow) || 0,
    Number(fin.totalRemaining) || 0
  );

  const financeBars = [
    {
      label: 'Phải thu học phí kỳ này',
      amount: fin.totalBilled || 0,
      tone: 'blue',
      sub: `${fin.invoiceCounts?.total || 0} hóa đơn phát hành`
    },
    {
      label: 'Đã thực thu học phí',
      amount: fin.totalCollected || 0,
      tone: 'emerald',
      sub: `Đạt ${fin.collectionRate || 0}% kế hoạch thu`
    },
    {
      label: 'Công nợ học phí còn đọng',
      amount: fin.totalRemaining || 0,
      tone: fin.totalRemaining > 0 ? 'rose' : 'slate',
      sub: `${(fin.invoiceCounts?.unpaid || 0) + (fin.invoiceCounts?.partial || 0)} hóa đơn chưa tất toán`
    },
    {
      label: 'Tổng chi Lương & Vận hành',
      amount: cash.totalOutflow || 0,
      tone: 'amber',
      sub: `Chi lương: ${formatCompactMoney(cash.payrollOutflow || 0)} · Vận hành/Bếp: ${formatCompactMoney((cash.operatingOutflow || 0) + (cash.purchaseOutflow || 0))}`
    }
  ];

  const [monthYear, monthNum] = String(data?.selectedMonth || '').split('-');
  const displayMonthLabel =
    monthNum && monthYear ? `Tháng ${monthNum}/${monthYear}` : String(data?.selectedMonth || 'Kỳ hiện tại');
  const financePeriodLink = monthNum && monthYear ? `/finance?period=${monthNum}-${monthYear}` : '/finance';

  return (
    <div className="bgh-workspace">
      {/* KHỐI 1: HÀNG ĐỢI PHÊ DUYỆT CHỐT CUỐI CỦA HIỆU TRƯỞNG */}
      {approvals.length > 0 && (
        <section className="bgh-section-card bgh-approval-strip-card" aria-label="Hàng đợi phê duyệt của Hiệu trưởng">
          <div className="bgh-section-head">
            <div>
              <span className="bgh-kicker">VIỆC CHỜ HIỆU TRƯỞNG PHÊ DUYỆT</span>
              <h2>
                Hàng đợi phê duyệt
                {totalPendingApprovals > 0 ? (
                  <span className="bgh-badge warning">{totalPendingApprovals} chờ duyệt</span>
                ) : (
                  <span className="bgh-badge emerald">Đã xử lý hết</span>
                )}
              </h2>
            </div>
          </div>

          <div
            className="bgh-approval-grid-4"
            style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}
          >
            {approvals.map((item) => {
              const hasPending = item.count > 0;
              return (
                <Link
                  key={item.key}
                  to={item.to}
                  className={`bgh-approval-card tone-${item.tone} ${hasPending ? 'has-pending' : ''}`}
                >
                  <div className="bgh-approval-top">
                    <span className="bgh-approval-title">{item.label}</span>
                    <strong className="bgh-approval-count">{item.count}</strong>
                  </div>
                  {item.amount !== null && item.amount > 0 ? (
                    <p className="bgh-approval-amount">Giá trị chờ duyệt: {formatMoney(item.amount)}</p>
                  ) : (
                    <p className="bgh-approval-desc">{item.desc}</p>
                  )}
                  <span className="bgh-approval-cta">
                    {hasPending ? 'Mở duyệt ngay →' : 'Xem danh sách →'}
                  </span>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {/* KHỐI 2: CHỈ SỐ BÁO CÁO CỐT LÕI TOÀN TRƯỜNG (THEO CÁC ADD-ON ĐƯỢC CẤP) */}
      <section
        className="bgh-kpi-grid-4"
        style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}
        aria-label="Chỉ số sức khỏe toàn trường"
      >
        {hasFinance && (
          <article className="bgh-kpi-card tone-emerald">
            <div className="bgh-kpi-head">
              <small>THỰC THU HỌC PHÍ ({displayMonthLabel.toUpperCase()})</small>
              <span className="bgh-kpi-icon emerald"><Icon name="money" size={19} /></span>
            </div>
            <strong>{formatMoney(fin.totalCollected || 0)}</strong>
            <div className="bgh-mini-progress">
              <i style={{ width: `${Math.min(100, fin.collectionRate || 0)}%` }} />
            </div>
            <p className="bgh-kpi-foot">
              Đạt <b>{fin.collectionRate || 0}%</b> / {formatCompactMoney(fin.totalBilled || 0)} · Nợ còn:{' '}
              <b className={fin.totalRemaining > 0 ? 'text-danger' : ''}>
                {formatCompactMoney(fin.totalRemaining || 0)}
              </b>
            </p>
          </article>
        )}

        {hasFinance && (
          <article className="bgh-kpi-card tone-blue">
            <div className="bgh-kpi-head">
              <small>DÒNG TIỀN RÒNG (THU TRỪ CHI)</small>
              <span className="bgh-kpi-icon blue"><Icon name="chart" size={19} /></span>
            </div>
            <strong className={(cash.netCashflow || 0) < 0 ? 'text-danger' : 'text-emerald'}>
              {(cash.netCashflow || 0) >= 0 ? '+' : ''}
              {formatMoney(cash.netCashflow || 0)}
            </strong>
            <p className="bgh-kpi-foot">
              Thu ghi sổ: <b>{formatCompactMoney(cash.tuitionIncome || 0)}</b> · Tổng chi:{' '}
              <b>{formatCompactMoney(cash.totalOutflow || 0)}</b>
            </p>
          </article>
        )}

        <article className="bgh-kpi-card tone-violet">
          <div className="bgh-kpi-head">
            <small>SĨ SỐ &amp; CHUYÊN CẦN HÔM NAY</small>
            <span className="bgh-kpi-icon violet"><Icon name="students" size={19} /></span>
          </div>
          <strong>
            {stu.attendedToday || 0} / {stu.totalEnrolled || 0} học sinh
          </strong>
          <div className="bgh-mini-progress violet">
            <i style={{ width: `${Math.min(100, stu.todayAttendanceRate || 0)}%` }} />
          </div>
          <p className="bgh-kpi-foot">
            Đi học <b>{stu.todayAttendanceRate || 0}%</b> · Lấp đầy lớp <b>{stu.occupancyRate || 0}%</b> · Mới tháng này:{' '}
            <b>+{stu.newAdmissionsInMonth || 0}</b>
          </p>
        </article>

        {hasHr ? (
          <article className="bgh-kpi-card tone-amber">
            <div className="bgh-kpi-head">
              <small>NHÂN SỰ &amp; QUỸ LƯƠNG THÁNG</small>
              <span className="bgh-kpi-icon amber"><Icon name="users" size={19} /></span>
            </div>
            <strong>
              {formatMoney(
                payroll.totalNetSalary > 0 ? payroll.totalNetSalary : payroll.estimatedBaseFund || 0
              )}
            </strong>
            <p className="bgh-kpi-foot">
              Đi làm hôm nay: <b>{hr.checkedInStaffToday || 0}/{hr.activeStaffCount || 0}</b> GV-NV ·{' '}
              {hr.shortageClassCount > 0 ? (
                <b className="text-danger">{hr.shortageClassCount} lớp thiếu GV</b>
              ) : (
                <b className="text-emerald">Đủ giáo viên lớp</b>
              )}
            </p>
          </article>
        ) : (
          <article className="bgh-kpi-card tone-amber">
            <div className="bgh-kpi-head">
              <small>PHÂN LỚP &amp; GIÁO VIÊN ĐỨNG LỚP</small>
              <span className="bgh-kpi-icon amber"><Icon name="classes" size={19} /></span>
            </div>
            <strong className={hr.shortageClassCount > 0 ? 'text-danger' : 'text-emerald'}>
              {hr.shortageClassCount > 0 ? `${hr.shortageClassCount} lớp thiếu GV` : 'Đủ giáo viên lớp'}
            </strong>
            <p className="bgh-kpi-foot">
              Đã điểm danh xong: <b>{stu.classesCompletedAttendance || 0}/{stu.totalClassrooms || 0}</b> lớp học
            </p>
          </article>
        )}
      </section>

      {/* THANH CHUYỂN NHANH CHẾ ĐỘ XEM BÁO CÁO (ĐƠN GIẢN, KHÔNG RỐI) */}
      <nav className="bgh-view-pills" aria-label="Chọn góc nhìn báo cáo">
        <button
          type="button"
          data-no-progress="true"
          className={effectiveView === 'all' ? 'active' : ''}
          onClick={() => setActiveView('all')}
        >
          <Icon name="chart" size={15} /> Toàn cảnh Báo cáo Nhà trường
        </button>
        {hasFinance && (
          <button
            type="button"
            data-no-progress="true"
            className={effectiveView === 'finance-classes' ? 'active' : ''}
            onClick={() => setActiveView('finance-classes')}
          >
            <Icon name="money" size={15} /> Thu học phí &amp; Công nợ từng lớp ({fin.byClass?.length || 0})
          </button>
        )}
        <button
          type="button"
          data-no-progress="true"
          className={effectiveView === 'attendance-classes' ? 'active' : ''}
          onClick={() => setActiveView('attendance-classes')}
        >
          <Icon name="classes" size={15} /> Sĩ số &amp; Chuyên cần các lớp ({stu.byClass?.length || 0})
        </button>
      </nav>

      {effectiveView === 'all' && (
        <>
          {/* HÀNG BÁO CÁO 1: TÀI CHÍNH THÁNG & SĨ SỐ - CHUYÊN CẦN */}
          <div
            className="bgh-two-col"
            style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))' }}
          >
            {/* BÁO CÁO 1: TÀI CHÍNH THÁNG */}
            {hasFinance && (
              <section className="bgh-section-card">
                <div className="bgh-section-head">
                  <div>
                    <span className="bgh-kicker">BÁO CÁO TÀI CHÍNH &amp; DÒNG TIỀN</span>
                    <h2>Thu – Chi – Công nợ ({displayMonthLabel})</h2>
                  </div>
                  <Link
                    to={financePeriodLink}
                    className="bgh-card-link"
                  >
                    Chi tiết Học phí →
                  </Link>
                </div>

                <div className="bgh-bar-chart-list">
                  {financeBars.map((bar) => {
                    const pct = Math.max(
                      bar.amount > 0 ? 4 : 0,
                      Math.round((bar.amount / maxFinanceBar) * 100)
                    );
                    return (
                      <div key={bar.label} className="bgh-bar-row">
                        <div className="bgh-bar-label-line">
                          <span>{bar.label}</span>
                          <strong>{formatMoney(bar.amount)}</strong>
                        </div>
                        <div className="bgh-bar-track">
                          <div className={`bgh-bar-fill tone-${bar.tone}`} style={{ width: `${pct}%` }} />
                        </div>
                        <small>{bar.sub}</small>
                      </div>
                    );
                  })}
                </div>

                <div className="bgh-stat-pills-row">
                  <span className="bgh-stat-pill emerald">
                    Đã đóng đủ: <b>{fin.invoiceCounts?.paid || 0}</b> HS
                  </span>
                  <span className="bgh-stat-pill amber">
                    Đóng một phần: <b>{fin.invoiceCounts?.partial || 0}</b> HS
                  </span>
                  <span className="bgh-stat-pill rose">
                    Chưa đóng: <b>{fin.invoiceCounts?.unpaid || 0}</b> HS
                  </span>
                  {fin.overdueDebt > 0 && (
                    <span className="bgh-stat-pill rose">
                      Quá hạn thu: <b>{formatCompactMoney(fin.overdueDebt)}</b>
                    </span>
                  )}
                </div>
              </section>
            )}

            {/* BÁO CÁO 2: SĨ SỐ, BIẾN ĐỘNG HỌC SINH & CHUYÊN CẦN */}
            <section className="bgh-section-card">
              <div className="bgh-section-head">
                <div>
                  <span className="bgh-kicker">BÁO CÁO SĨ SỐ &amp; CHUYÊN CẦN</span>
                  <h2>Biến động Học sinh &amp; Tỷ lệ đi học</h2>
                </div>
                {hasStudents && (
                  <Link to="/students" className="bgh-card-link">
                    Hồ sơ Học sinh →
                  </Link>
                )}
              </div>

              <div className="bgh-mini-metrics-4">
                <div className="bgh-mini-metric">
                  <small>Đang theo học</small>
                  <strong>{stu.totalEnrolled || 0}</strong>
                  <span>/{stu.totalCapacity || 0} chỗ ({stu.occupancyRate || 0}%)</span>
                </div>
                <div className="bgh-mini-metric emerald">
                  <small>Nhập học mới</small>
                  <strong>+{stu.newAdmissionsInMonth || 0}</strong>
                  <span>Trong {displayMonthLabel.toLowerCase()}</span>
                </div>
                <div className="bgh-mini-metric amber">
                  <small>Bảo lưu / Tạm nghỉ</small>
                  <strong>{stu.temporarilyAbsentCount || 0}</strong>
                  <span>Chờ nhập học: {stu.pendingAdmissionCount || 0}</span>
                </div>
                <div className="bgh-mini-metric slate">
                  <small>Thôi học / Chuyển</small>
                  <strong>{stu.withdrawnOrTransferredCount || 0}</strong>
                  <span>Lũy kế hồ sơ</span>
                </div>
              </div>

              <div className="bgh-block-comparison">
                {[stu.blocks?.nursery, stu.blocks?.kindergarten].filter(Boolean).map((blk) => (
                  <div key={blk.label} className="bgh-block-item">
                    <div className="bgh-bar-label-line">
                      <span>{blk.label}</span>
                      <strong>
                        {blk.attendedToday}/{blk.enrolled} trẻ ({blk.rate}%)
                      </strong>
                    </div>
                    <div className="bgh-bar-track">
                      <div className="bgh-bar-fill tone-violet" style={{ width: `${blk.rate}%` }} />
                    </div>
                  </div>
                ))}
              </div>

              <div className="bgh-stat-pills-row">
                <span className="bgh-stat-pill emerald">Có mặt đúng giờ: <b>{stu.presentToday || 0}</b></span>
                <span className="bgh-stat-pill amber">Đi muộn: <b>{stu.lateToday || 0}</b></span>
                <span className="bgh-stat-pill blue">Nghỉ có phép: <b>{stu.excusedAbsentToday || 0}</b></span>
                <span className="bgh-stat-pill rose">Vắng/Chưa điểm danh: <b>{(stu.unexcusedAbsentToday || 0) + (stu.notCheckedInToday || 0)}</b></span>
              </div>
            </section>
          </div>

          {/* HÀNG BÁO CÁO 2: NHÂN SỰ & QUỸ LƯƠNG + BẾP ĂN BÁN TRÚ 24H + PHỤ HUYNH & AN NINH */}
          {(hasHr || hasNutrition || showParentSecurityCard) && (
            <div
              className="bgh-three-col"
              style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))' }}
            >
              {/* BÁO CÁO 3: NHÂN SỰ & QUỸ LƯƠNG */}
              {hasHr && (
                <section className="bgh-section-card">
                  <div className="bgh-section-head">
                    <div>
                      <span className="bgh-kicker">NHÂN SỰ &amp; QUỸ LƯƠNG</span>
                      <h2>Đội ngũ &amp; Chi lương tháng</h2>
                    </div>
                    <Link to="/hr" className="bgh-card-link">Nhân sự →</Link>
                  </div>

                  <div className="bgh-fact-rows">
                    <div className="bgh-fact-row">
                      <span>Nhân sự đi làm hôm nay</span>
                      <strong>{hr.checkedInStaffToday || 0} / {hr.activeStaffCount || 0} người</strong>
                    </div>
                    <div className="bgh-fact-row">
                      <span>Đang nghỉ phép / chế độ</span>
                      <strong>{hr.onLeaveStaffCount || 0} người (Chờ duyệt: {hr.pendingLeaveCount || 0})</strong>
                    </div>
                    <div className="bgh-fact-row">
                      <span>Tình trạng giáo viên đứng lớp</span>
                      <strong className={hr.shortageClassCount > 0 ? 'text-danger' : 'text-emerald'}>
                        {hr.shortageClassCount > 0
                          ? `Thiếu ${hr.missingTeacherTotal} GV tại ${hr.shortageClassCount} lớp`
                          : 'Đủ giáo viên tất cả lớp'}
                      </strong>
                    </div>
                    <div className="bgh-fact-row">
                      <span>Quỹ lương tính trong kỳ</span>
                      <strong>
                        {payroll.totalNetSalary > 0
                          ? formatMoney(payroll.totalNetSalary)
                          : `${formatMoney(payroll.estimatedBaseFund || 0)} (Định mức)`}
                      </strong>
                    </div>
                    <div className="bgh-fact-row">
                      <span>Đã thanh toán lương</span>
                      <strong className="text-emerald">
                        {formatMoney(payroll.paidAmount || 0)} ({payroll.paidCount || 0} phiếu)
                      </strong>
                    </div>
                  </div>
                </section>
              )}

              {/* BÁO CÁO 4: AN TOÀN BẾP ĂN BÁN TRÚ */}
              {hasNutrition && (
                <section className="bgh-section-card">
                  <div className="bgh-section-head">
                    <div>
                      <span className="bgh-kicker">AN TOÀN BÁN TRÚ 24H</span>
                      <h2>Suất nấu, Lưu mẫu &amp; Dị ứng</h2>
                    </div>
                    <Link to="/nutrition" className="bgh-card-link">Bếp ăn →</Link>
                  </div>

                  <div className="bgh-fact-rows">
                    <div className="bgh-fact-row">
                      <span>Thực đơn áp dụng</span>
                      <strong>{kit.activeMenuName}</strong>
                    </div>
                    <div className="bgh-fact-row">
                      <span>Đối chiếu suất ăn hôm nay</span>
                      <strong>
                        Đi học: {kit.attendedStudentsToday} · Báo nấu: {kit.plannedMealsToday} · Thực nấu: {kit.cookedMealsToday}
                      </strong>
                    </div>
                    <div className="bgh-fact-row">
                      <span>Lưu mẫu thức ăn 24h</span>
                      <strong className={kit.sample24h?.isSample24hComplete ? 'text-emerald' : 'text-warning'}>
                        {kit.sample24h?.isSample24hComplete
                          ? `✓ Đã lưu mẫu an toàn (${kit.sample24h.storedSamplesCount} bữa)`
                          : 'Chưa hoàn tất lưu mẫu hôm nay'}
                      </strong>
                    </div>
                    <div className="bgh-fact-row">
                      <span>Học sinh có cơ địa dị ứng</span>
                      <strong>{kit.allergyStudentCount || 0} trẻ (đã ghim cảnh báo bếp)</strong>
                    </div>
                    <div className="bgh-fact-row">
                      <span>Kho thực phẩm cận / quá hạn</span>
                      <strong className={kit.nearExpiryCount > 0 ? 'text-danger' : 'text-emerald'}>
                        {kit.nearExpiryCount > 0 ? `${kit.nearExpiryCount} lô cần kiểm tra` : '0 lô cận hạn'}
                      </strong>
                    </div>
                  </div>
                </section>
              )}

              {/* BÁO CÁO 5: GÓP Ý PHỤ HUYNH, HỒ SƠ & AN NINH CỔNG */}
              {showParentSecurityCard && (
                <section className="bgh-section-card">
                  <div className="bgh-section-head">
                    <div>
                      <span className="bgh-kicker">PHỤ HUYNH &amp; AN TOÀN TRƯỜNG HỌC</span>
                      <h2>Tương tác Gia đình &amp; Đón trả</h2>
                    </div>
                    {hasFeedback && (
                      <Link to="/parent-feedback" className="bgh-card-link">Xem góp ý →</Link>
                    )}
                  </div>

                  <div className="bgh-fact-rows">
                    {hasFeedback && (
                      <>
                        <div className="bgh-fact-row">
                          <span>Góp ý phụ huynh chờ phản hồi</span>
                          <strong className={app.feedback?.pendingCount > 0 ? 'text-warning' : 'text-emerald'}>
                            {app.feedback?.pendingCount || 0} ý kiến (Tháng này: {app.feedback?.monthlyTotal || 0})
                          </strong>
                        </div>
                        <div className="bgh-fact-row">
                          <span>Yêu cầu sửa hồ sơ / người đón</span>
                          <strong>
                            <Link to="/student-profile-change-requests" className="bgh-inline-link">
                              {app.pendingProfileChanges?.length || 0} hồ sơ chờ duyệt
                            </Link>
                          </strong>
                        </div>
                      </>
                    )}
                    {hasPickups && (
                      <div className="bgh-fact-row">
                        <span>Đón trả trẻ hôm nay</span>
                        <strong>
                          Đã đón: {stu.pickedUpToday || 0} · Đang ở lớp: {stu.atSchoolWaitingPickup || 0}
                        </strong>
                      </div>
                    )}
                    {hasGuard && (
                      <div className="bgh-fact-row">
                        <span>An ninh cổng trường</span>
                        <strong className={app.security?.openCount > 0 ? 'text-danger' : 'text-emerald'}>
                          {app.security?.openCount > 0
                            ? `${app.security.openCount} sự cố đang mở (${app.security.emergencyCount} khẩn cấp)`
                            : '✓ Cổng trường an toàn, ổn định'}
                        </strong>
                      </div>
                    )}
                  </div>

                  {hasGuard && app.security?.openCount > 0 && (
                    <Link to="/guard?tab=incidents" className="bgh-alert-banner-link">
                      <Icon name="shield" size={15} /> Mở kiểm tra {app.security.openCount} sự cố an ninh cổng →
                    </Link>
                  )}
                </section>
              )}
            </div>
          )}
        </>
      )}

      {/* BẢNG CHI TIẾT THU HỌC PHÍ & CÔNG NỢ TỪNG LỚP */}
      {effectiveView === 'finance-classes' && hasFinance && (
        <section className="bgh-section-card">
          <div className="bgh-section-head">
            <div>
              <span className="bgh-kicker">CHI TIẾT TÀI CHÍNH THEO LỚP ({displayMonthLabel.toUpperCase()})</span>
              <h2>Tiến độ Thu học phí &amp; Công nợ từng lớp</h2>
            </div>
            <Link
              to={financePeriodLink}
              className="button button-secondary"
            >
              Mở Quản lý Hóa đơn Học phí
            </Link>
          </div>

          {fin.byClass?.length ? (
            <div className="table-wrap">
              <table className="data-table bgh-clean-table">
                <thead>
                  <tr>
                    <th>Lớp học</th>
                    <th>Số hóa đơn</th>
                    <th>Tổng phải thu</th>
                    <th>Đã thực thu</th>
                    <th>Công nợ còn lại</th>
                    <th>Tiến độ thu</th>
                  </tr>
                </thead>
                <tbody>
                  {fin.byClass.map((row) => (
                    <tr key={String(row.classroomId || row.className)}>
                      <td><strong>{row.className}</strong></td>
                      <td>{row.invoices} HS</td>
                      <td>{formatMoney(row.billed)}</td>
                      <td className="text-emerald"><strong>{formatMoney(row.paidToDate)}</strong></td>
                      <td className={row.remaining > 0 ? 'text-danger' : ''}>
                        {formatMoney(row.remaining)}
                      </td>
                      <td style={{ minWidth: 150 }}>
                        <div className="bgh-table-progress">
                          <div><i style={{ width: `${row.collectionRate}%` }} /></div>
                          <span>{row.collectionRate}%</span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="bgh-empty-box">
              Chưa phát hành hóa đơn học phí nào trong kỳ {displayMonthLabel}.
            </div>
          )}
        </section>
      )}

      {/* BẢNG CHI TIẾT SĨ SỐ, CHUYÊN CẦN & BÁN TRÚ TỪNG LỚP */}
      {effectiveView === 'attendance-classes' && (
        <ClassOperationsTable classes={stu.byClass || []} showTeacherLink={false} tenant={tenant} />
      )}
    </div>
  );
}

/* ============================================================================
   2. GIAO DIỆN PHÓ HIỆU TRƯỞNG: ĐIỀU HÀNH CHUYÊN MÔN, SỔ BÉ & BÁN TRÚ 24H
   ============================================================================ */
function VicePrincipalOperationsWorkspace({ data, classFilter, setClassFilter, tenant }) {
  const hasDailyCare = isTenantModuleEnabled('daily_care', tenant);
  const hasNutrition = isTenantModuleEnabled('nutrition', tenant);
  const hasPickups = isTenantModuleEnabled('pickups', tenant);
  const hasHr = isTenantModuleEnabled('hr', tenant);
  const hasFeedback = isTenantModuleEnabled('feedback', tenant);

  const stu = data.studentsAndAttendance || {};
  const hr = data.hrAndPayroll || {};
  const kit = data.boardingAndKitchen || {};
  const app = data.approvalsAndAlerts || {};
  const careApprovals = (app.academicCareApprovals || []).filter((item) =>
    isRouteAllowedByTenant(item.to, tenant)
  );
  const allClasses = useMemo(() => stu.byClass || [], [stu.byClass]);
  const effectiveFilter = !hasDailyCare && classFilter === 'missing-care' ? 'all' : classFilter;

  const filteredClasses = useMemo(() => {
    if (effectiveFilter === 'unmarked') {
      return allClasses.filter((c) => c.enrolled > 0 && c.notCheckedInToday > 0);
    }
    if (effectiveFilter === 'missing-care' && hasDailyCare) {
      return allClasses.filter((c) => c.enrolled > 0 && !c.hasDailyCareToday);
    }
    if (effectiveFilter === 'nursery') {
      return allClasses.filter((c) => c.ageBucket === 'nursery');
    }
    if (effectiveFilter === 'kindergarten') {
      return allClasses.filter((c) => c.ageBucket === 'kindergarten');
    }
    return allClasses;
  }, [allClasses, effectiveFilter, hasDailyCare]);

  const filterChips = [
    ['all', `Tất cả lớp (${allClasses.length})`],
    [
      'unmarked',
      `Chưa điểm danh xong (${allClasses.filter((c) => c.enrolled > 0 && c.notCheckedInToday > 0).length})`
    ],
    ...(hasDailyCare
      ? [
          [
            'missing-care',
            `Chưa ghi Sổ bé (${allClasses.filter((c) => c.enrolled > 0 && !c.hasDailyCareToday).length})`
          ]
        ]
      : []),
    ['nursery', 'Khối Nhà trẻ'],
    ['kindergarten', 'Khối Mẫu giáo']
  ];

  return (
    <div className="bgh-workspace">
      {/* KHỐI 1: VIỆC CẦN PHÓ HIỆU TRƯỞNG DUYỆT / XỬ LÝ TRONG NGÀY */}
      {careApprovals.length > 0 && (
        <section className="bgh-section-card bgh-approval-strip-card" aria-label="Công việc chuyên môn cần duyệt">
          <div className="bgh-section-head">
            <div>
              <span className="bgh-kicker">ĐIỀU HÀNH CHUYÊN MÔN &amp; PHỤ HUYNH</span>
              <h2>Hồ sơ chuyên môn chờ Phó Hiệu trưởng xử lý</h2>
            </div>
            <span className="bgh-updated-hint">Tập trung điều hành chuyên môn và chăm sóc trẻ hằng ngày</span>
          </div>

          <div
            className="bgh-approval-grid-3"
            style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}
          >
            {careApprovals.map((item) => {
              const hasPending = item.count > 0;
              return (
                <Link
                  key={item.key}
                  to={item.to}
                  className={`bgh-approval-card tone-${item.tone} ${hasPending ? 'has-pending' : ''}`}
                >
                  <div className="bgh-approval-top">
                    <span className="bgh-approval-title">{item.label}</span>
                    <strong className="bgh-approval-count">{item.count}</strong>
                  </div>
                  <p className="bgh-approval-desc">{item.desc}</p>
                  <span className="bgh-approval-cta">
                    {hasPending ? 'Xử lý ngay →' : 'Mở kiểm tra →'}
                  </span>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {/* KHỐI 2: CHỈ SỐ CHUYÊN MÔN – NUÔI DƯỠNG HÔM NAY */}
      <section
        className="bgh-kpi-grid-4"
        style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}
        aria-label="Chỉ số chuyên môn và bán trú hôm nay"
      >
        <article className="bgh-kpi-card tone-blue">
          <div className="bgh-kpi-head">
            <small>ĐIỂM DANH CÁC LỚP HÔM NAY</small>
            <span className="bgh-kpi-icon blue"><Icon name="attendance" size={19} /></span>
          </div>
          <strong>
            {stu.attendedToday || 0} / {stu.totalEnrolled || 0} bé đến lớp
          </strong>
          <div className="bgh-mini-progress">
            <i style={{ width: `${Math.min(100, stu.todayAttendanceRate || 0)}%` }} />
          </div>
          <p className="bgh-kpi-foot">
            Đã chốt điểm danh: <b>{stu.classesCompletedAttendance || 0}/{stu.totalClassrooms || 0}</b> lớp · Chưa điểm danh:{' '}
            <b>{stu.notCheckedInToday || 0}</b> bé
          </p>
        </article>

        {hasDailyCare && (
          <article className="bgh-kpi-card tone-violet">
            <div className="bgh-kpi-head">
              <small>SỔ CHĂM SÓC BÉ HÀNG NGÀY</small>
              <span className="bgh-kpi-icon violet"><Icon name="students" size={19} /></span>
            </div>
            <strong>
              {stu.classesWithDailyCare || 0} / {stu.totalClassrooms || 0} lớp đã ghi sổ
            </strong>
            <p className="bgh-kpi-foot">
              Cập nhật bữa ăn, giấc ngủ trưa &amp; theo dõi sức khỏe trẻ tại lớp
            </p>
          </article>
        )}

        {hasNutrition && (
          <article className="bgh-kpi-card tone-amber">
            <div className="bgh-kpi-head">
              <small>SUẤT ĂN BÁN TRÚ &amp; LƯU MẪU 24H</small>
              <span className="bgh-kpi-icon amber"><Icon name="utensils" size={19} /></span>
            </div>
            <strong>
              {kit.cookedMealsToday || 0} suất thực nấu
            </strong>
            <p className="bgh-kpi-foot">
              {kit.sample24h?.isSample24hComplete ? (
                <b className="text-emerald">✓ Đã lưu mẫu 24h</b>
              ) : (
                <b className="text-warning">Chờ lưu mẫu 24h</b>
              )}{' '}
              · Trẻ dị ứng: <b>{kit.allergyStudentCount || 0} bé</b>
            </p>
          </article>
        )}

        <article className="bgh-kpi-card tone-emerald">
          <div className="bgh-kpi-head">
            <small>{hasPickups ? 'GIÁO VIÊN LỚP & AN TOÀN ĐÓN TRẢ' : 'TÌNH TRẠNG GIÁO VIÊN ĐỨNG LỚP'}</small>
            <span className="bgh-kpi-icon emerald"><Icon name="shield" size={19} /></span>
          </div>
          <strong className={hr.shortageClassCount > 0 ? 'text-danger' : 'text-emerald'}>
            {hr.shortageClassCount > 0 ? `${hr.shortageClassCount} lớp thiếu GV` : 'Đủ giáo viên các lớp'}
          </strong>
          <p className="bgh-kpi-foot">
            {hasPickups ? (
              <>
                Đã đón về: <b>{stu.pickedUpToday || 0}</b> bé · Đang ở lớp: <b>{stu.atSchoolWaitingPickup || 0}</b> bé
              </>
            ) : (
              <>
                Tổng số lớp đang hoạt động: <b>{stu.totalClassrooms || 0}</b> lớp
              </>
            )}
          </p>
        </article>
      </section>

      {/* KHỐI 3: BẢNG GIÁM SÁT TRỰC QUAN TỪNG LỚP TRONG NGÀY */}
      <div className="bgh-filter-bar">
        {filterChips.map(([key, label]) => (
          <button
            key={key}
            type="button"
            data-no-progress="true"
            className={`bgh-chip ${effectiveFilter === key ? 'active' : ''}`}
            onClick={() => setClassFilter(key)}
          >
            {label}
          </button>
        ))}
      </div>

      <ClassOperationsTable classes={filteredClasses} showTeacherLink tenant={tenant} />

      {/* KHỐI 4: GIÁM SÁT BẾP ĂN BÁN TRÚ 24H & ĐƠN NGHỈ GIÁO VIÊN / PHẢN HỒI PHỤ HUYNH */}
      {(hasNutrition || hasHr || hasFeedback) && (
        <div
          className="bgh-two-col"
          style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))' }}
        >
          {hasNutrition && (
            <section className="bgh-section-card">
              <div className="bgh-section-head">
                <div>
                  <span className="bgh-kicker">GIÁM SÁT NUÔI DƯỠNG &amp; AN TOÀN THỰC PHẨM</span>
                  <h2>Thực đơn, Lưu mẫu 24h &amp; Trẻ dị ứng</h2>
                </div>
                <Link to="/nutrition" className="bgh-card-link">Mở phân hệ Bếp →</Link>
              </div>

              <div className="bgh-fact-rows">
                <div className="bgh-fact-row">
                  <span>Thực đơn tuần hiện tại</span>
                  <strong>{kit.activeMenuName}</strong>
                </div>
                <div className="bgh-fact-row">
                  <span>Đối chiếu báo suất &amp; chia lớp</span>
                  <strong>
                    Trẻ có mặt: {kit.attendedStudentsToday} · Báo bếp: {kit.plannedMealsToday} · Đã nấu: {kit.cookedMealsToday}
                  </strong>
                </div>
                <div className="bgh-fact-row">
                  <span>Kiểm thực 3 bước &amp; Lưu mẫu 24h</span>
                  <strong className={kit.sample24h?.isSample24hComplete ? 'text-emerald' : 'text-warning'}>
                    {kit.sample24h?.isSample24hComplete
                      ? `Đạt chuẩn (${kit.sample24h.storedSamplesCount} mẫu lưu)`
                      : 'Cần nhắc Trưởng bếp cập nhật lưu mẫu'}
                  </strong>
                </div>
                <div className="bgh-fact-row">
                  <span>Nguyên liệu kho cận / hết hạn</span>
                  <strong className={kit.nearExpiryCount > 0 ? 'text-danger' : 'text-emerald'}>
                    {kit.nearExpiryCount > 0 ? `${kit.nearExpiryCount} mặt hàng cần xử lý` : 'Kho thực phẩm an toàn'}
                  </strong>
                </div>
              </div>

              {kit.allergyStudents?.length > 0 && (
                <div className="bgh-sublist-box">
                  <strong>Lưu ý trẻ dị ứng thực phẩm tại các lớp ({kit.allergyStudentCount} bé):</strong>
                  <div className="bgh-allergy-tags">
                    {kit.allergyStudents.slice(0, 8).map((st) => (
                      <span key={String(st.studentId)} className="bgh-allergy-chip">
                        <b>{st.studentName}</b> ({st.className}): {(st.allergens || []).join(', ')}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}

          {(hasHr || hasFeedback) && (
            <section className="bgh-section-card">
              <div className="bgh-section-head">
                <div>
                  <span className="bgh-kicker">
                    {hasHr && hasFeedback
                      ? 'LỊCH TRỰC GIÁO VIÊN & Ý KIẾN PHỤ HUYNH'
                      : hasHr
                        ? 'LỊCH TRỰC & ĐƠN NGHỈ GIÁO VIÊN'
                        : 'Ý KIẾN & PHẢN HỒI PHỤ HUYNH'}
                  </span>
                  <h2>
                    {hasHr && hasFeedback
                      ? 'Đơn xin nghỉ phép & Góp ý mới nhất'
                      : hasHr
                        ? 'Đơn xin nghỉ phép chờ duyệt'
                        : 'Góp ý mới nhất từ Phụ huynh'}
                  </h2>
                </div>
                {hasHr ? (
                  <Link to="/hr?tab=leave" className="bgh-card-link">Quản lý đơn nghỉ →</Link>
                ) : (
                  <Link to="/parent-feedback" className="bgh-card-link">Tất cả góp ý →</Link>
                )}
              </div>

              {hasHr && (
                hr.pendingLeaves?.length > 0 ? (
                  <div className="bgh-compact-list">
                    {hr.pendingLeaves.map((lv) => (
                      <div key={String(lv._id)} className="bgh-compact-item">
                        <div>
                          <strong>{lv.employeeName || 'Nhân sự'}</strong>
                          <small>
                            {LEAVE_TYPE_LABELS[lv.leaveType] || lv.leaveType || 'Xin nghỉ'} · {formatDateVi(lv.startDate)} →{' '}
                            {formatDateVi(lv.endDate)}
                          </small>
                          {lv.reason && <p>{lv.reason}</p>}
                        </div>
                        <Link to="/hr?tab=leave" className="button button-secondary">
                          Duyệt
                        </Link>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="bgh-empty-inline">✓ Không có đơn xin nghỉ phép nào đang chờ duyệt.</div>
                )
              )}

              {hasFeedback && (
                <div
                  style={
                    hasHr
                      ? { marginTop: 14, paddingTop: 12, borderTop: '1px dashed #e2e8f0' }
                      : undefined
                  }
                >
                  {hasHr && (
                    <div className="bgh-bar-label-line" style={{ marginBottom: 8 }}>
                      <strong style={{ fontSize: 13.5, color: '#0f172a' }}>Góp ý gần đây từ Phụ huynh</strong>
                      <Link to="/parent-feedback" className="bgh-card-link">Tất cả góp ý →</Link>
                    </div>
                  )}
                  {app.feedback?.recentItems?.length > 0 ? (
                    <div className="bgh-compact-list">
                      {app.feedback.recentItems.slice(0, 3).map((fb) => (
                        <div key={String(fb._id)} className="bgh-compact-item">
                          <div>
                            <strong>{fb.subject || fb.title || fb.studentName || 'Phản hồi phụ huynh'}</strong>
                            <small>
                              Bé: {fb.studentName || '—'} · {formatDateVi(fb.createdAt)}
                            </small>
                          </div>
                          <span className={`bgh-badge ${fb.status === 'pending' ? 'warning' : 'emerald'}`}>
                            {fb.status === 'pending' ? 'Chờ trả lời' : 'Đã phản hồi'}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="bgh-empty-inline">Chưa có góp ý mới từ phụ huynh.</div>
                  )}
                </div>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}

/* ============================================================================
   BẢNG DÙNG CHUNG: TÌNH HÌNH SĨ SỐ, ĐIỂM DANH, SỔ BÉ & SUẤT ĂN TỪNG LỚP
   ============================================================================ */
function ClassOperationsTable({ classes, showTeacherLink, tenant }) {
  const hasPickups = isTenantModuleEnabled('pickups', tenant);
  const hasDailyCare = isTenantModuleEnabled('daily_care', tenant);
  const hasNutrition = isTenantModuleEnabled('nutrition', tenant);
  const hasAttendance = isTenantModuleEnabled('attendance', tenant);
  const hasClassrooms = isTenantModuleEnabled('classrooms', tenant);

  return (
    <section className="bgh-section-card">
      <div className="bgh-section-head">
        <div>
          <span className="bgh-kicker">THEO DÕI TRỰC TIẾP TỪNG LỚP TRONG NGÀY</span>
          <h2>Chất lượng Chuyên cần &amp; Vận hành các lớp ({classes.length} lớp)</h2>
        </div>
        {showTeacherLink && hasClassrooms && (
          <Link to="/classrooms" className="button button-secondary">
            Quản lý Lớp &amp; Giáo viên
          </Link>
        )}
      </div>

      {classes.length > 0 ? (
        <div className="table-wrap">
          <table className="data-table bgh-clean-table">
            <thead>
              <tr>
                <th>Lớp học &amp; Chủ nhiệm</th>
                <th>Có mặt / Sĩ số</th>
                {hasPickups && <th>Đón trả trẻ</th>}
                {hasDailyCare && <th>Sổ chăm sóc bé</th>}
                {hasNutrition && <th>Suất ăn &amp; Dị ứng</th>}
                {hasAttendance && <th>Thao tác</th>}
              </tr>
            </thead>
            <tbody>
              {classes.map((cls) => (
                <tr key={String(cls.classroomId)}>
                  <td>
                    <strong>{cls.className}</strong>
                    <small style={{ display: 'block', color: '#64748b' }}>
                      GVCN: {cls.homeroomTeacherName} · {cls.campus}
                    </small>
                  </td>
                  <td style={{ minWidth: 155 }}>
                    <div className="bgh-table-progress">
                      <div><i style={{ width: `${cls.attendanceRate}%` }} /></div>
                      <span>
                        <b>{cls.attendedToday}</b>/{cls.enrolled} ({cls.attendanceRate}%)
                      </span>
                    </div>
                    {cls.notCheckedInToday > 0 && (
                      <small style={{ color: '#b45309', fontWeight: 600 }}>
                        Còn {cls.notCheckedInToday} bé chưa điểm danh
                      </small>
                    )}
                  </td>
                  {hasPickups && (
                    <td>
                      <span style={{ fontSize: 13 }}>
                        Đã về: <b>{cls.pickedUpToday}</b> · Ở lớp: <b>{cls.waitingPickupToday}</b>
                      </span>
                    </td>
                  )}
                  {hasDailyCare && (
                    <td>
                      {cls.hasDailyCareToday ? (
                        <div>
                          <span className="bgh-badge emerald">✓ Đã ghi sổ hôm nay</span>
                          {cls.careSummary?.recordedByName && (
                            <small style={{ display: 'block', color: '#64748b', marginTop: 3 }}>
                              GV: {cls.careSummary.recordedByName}
                            </small>
                          )}
                        </div>
                      ) : (
                        <span className="bgh-badge neutral">Chưa cập nhật sổ</span>
                      )}
                    </td>
                  )}
                  {hasNutrition && (
                    <td>
                      <span style={{ fontSize: 13 }}>
                        {cls.mealServing
                          ? `Thực nấu: ${cls.mealServing.cookedCount} suất`
                          : 'Chưa chốt suất'}
                      </span>
                      {cls.allergyCount > 0 && (
                        <small style={{ display: 'block', color: '#dc2626', fontWeight: 600 }}>
                          Lưu ý {cls.allergyCount} bé dị ứng
                        </small>
                      )}
                    </td>
                  )}
                  {hasAttendance && (
                    <td>
                      <Link
                        to={`/attendance/class/${cls.classroomId}`}
                        className="button button-secondary"
                        style={{ padding: '6px 11px', fontSize: 12.5 }}
                      >
                        Điểm danh lớp
                      </Link>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="bgh-empty-box">Không có lớp học nào khớp bộ lọc đang chọn.</div>
      )}
    </section>
  );
}
