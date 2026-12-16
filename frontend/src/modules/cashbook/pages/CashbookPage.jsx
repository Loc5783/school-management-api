import AppShell from '../../../components/AppShell';
import CashbookReconciliationModal from '../components/CashbookReconciliationModal';
import CashbookSummarySection from '../components/CashbookSummarySection';
import CashbookTablesSection from '../components/CashbookTablesSection';
import { useCashbook } from '../hooks/useCashbook';
import '../styles/cashbook.css';

/**
 * Trang Sổ quỹ & Đối soát Thu – Chi (`CashbookPage`).
 * Chỉ đảm nhận bố cục cấp trang và kết nối `useCashbook` xuống các thành phần UI chuyên biệt.
 */
export default function CashbookPage() {
  const {
    today,
    canSave,
    filter,
    setFilter,
    state,
    selectedDay,
    form,
    setForm,
    saving,
    exporting,
    error,
    modalError,
    notice,
    handleApplyFilter,
    handlePageChange,
    handleExport,
    openDayModal,
    closeDayModal,
    handleSaveReconciliation
  } = useCashbook();

  return (
    <AppShell
      title="Đối soát thu – chi"
      subtitle="Sổ nội bộ theo ngày giao dịch; so với sổ quỹ và sao kê do kế toán nhập."
    >
      <div className="accounting-cashbook">
        <CashbookSummarySection
          filter={filter}
          onFilterChange={setFilter}
          onApplyFilter={handleApplyFilter}
          onExport={handleExport}
          exporting={exporting}
          error={error}
          notice={notice}
          totals={state.overall}
        />

        <CashbookTablesSection
          state={state}
          today={today}
          canSave={canSave}
          exporting={exporting}
          onExport={handleExport}
          onOpenDay={openDayModal}
          onPageChange={handlePageChange}
        />
      </div>

      <CashbookReconciliationModal
        selectedDay={selectedDay}
        form={form}
        onFormChange={setForm}
        saving={saving}
        modalError={modalError}
        onClose={closeDayModal}
        onSubmit={handleSaveReconciliation}
      />
    </AppShell>
  );
}
