/**
 * @fileoverview Hộp thoại Hồ sơ Căn cứ Pháp lý & Định mức Dinh dưỡng Mầm non Quốc gia (`NutritionLegalReferenceModal`).
 * Thiết kế độ tương phản cao (WCAG AAA), cỡ chữ lớn rõ nét & SVG Icon đồng nhất cho người lớn tuổi / cận thị.
 */
import { useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon';
import {
  NUTRITION_LEGAL_DOCUMENTS_CLIENT,
  STANDARDS_BY_SCHEDULE_MODE
} from '../utils/nutritionAnalytics';
import { useModalIsolation } from '../utils/nutritionHelpers';
import '../styles/nutritionAccessibleUi.css';

const buildLegalTabs = (docCount) => [
  { key: 'standards', icon: 'chart', label: 'Định mức Kcal & P–L–G (2 Khung Pháp lý)' },
  { key: 'micronutrients', icon: 'flask', label: 'Định mức Vi chất & Muối Natri (Bộ Y tế)' },
  { key: 'documents', icon: 'scale', label: `${docCount} Văn bản Quy phạm Pháp luật` }
];

const TH_STYLE = {
  textAlign: 'left',
  padding: '12px 14px',
  background: '#F1F5F9',
  borderBottom: '2px solid #94A3B8',
  color: '#0F172A',
  fontWeight: 800,
  fontSize: 14,
  whiteSpace: 'nowrap'
};

const TD_STYLE = {
  padding: '12px 14px',
  borderBottom: '1px solid #CBD5E1',
  color: '#0F172A',
  fontSize: 14.5,
  lineHeight: 1.5,
  verticalAlign: 'top'
};

export default function NutritionLegalReferenceModal({ isOpen, onClose, customLegalDocs = null }) {
  const [activeTab, setActiveTab] = useState('standards');
  useModalIsolation(Boolean(isOpen), onClose, false);

  if (!isOpen) return null;

  const docs = Array.isArray(customLegalDocs) && customLegalDocs.length > 0
    ? customLegalDocs
    : NUTRITION_LEGAL_DOCUMENTS_CLIENT;

  const moetRows = Object.values(STANDARDS_BY_SCHEDULE_MODE.standard_moet).filter((r) => r.key !== 'all');
  const fullRows = Object.values(STANDARDS_BY_SCHEDULE_MODE.full_boarding_breakfast).filter((r) => r.key !== 'all');

  return createPortal(
    <div
      className="modal-backdrop"
      role="presentation"
      style={{ zIndex: 1420 }}
      onMouseDown={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div
        className="content-card"
        role="dialog"
        aria-modal="true"
        aria-label="Hồ sơ Căn cứ Pháp lý & Định mức Dinh dưỡng Quốc gia"
        style={{
          maxWidth: 980,
          width: '96%',
          maxHeight: 'min(92dvh, 900px)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          padding: 0,
          borderRadius: 18,
          border: '1.5px solid #94A3B8',
          background: '#FFFFFF'
        }}
      >
        {/* HEADER */}
        <div
          style={{
            padding: '20px 24px 16px',
            borderBottom: '1.5px solid #CBD5E1',
            background: '#F8FAFC',
            flexShrink: 0
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 14 }}>
            <div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                <span className="na-badge na-badge-green">
                  <Icon name="scale" size={15} /> CHUẨN PHÁP LÝ BỘ GD&amp;ĐT · BỘ Y TẾ · VIỆN DINH DƯỠNG
                </span>
                <span className="na-badge na-badge-amber">
                  Sẵn sàng phục vụ kiểm tra chuyên môn bán trú
                </span>
              </div>
              <h2 style={{ margin: 0, fontSize: 22, fontWeight: 800, color: '#0F172A', lineHeight: 1.3 }}>
                Hồ sơ Căn cứ Văn bản Pháp quy &amp; Định mức Dinh dưỡng Mầm non
              </h2>
              <p style={{ margin: '6px 0 0', fontSize: 14.5, color: '#1E293B', lineHeight: 1.5 }}>
                Toàn bộ hàm lượng dinh dưỡng 100g, định mức Kcal, tỷ lệ P–L–G, vi chất và quy trình lưu mẫu 24h trên hệ thống đều có truy xuất nguồn văn bản Nhà nước rõ ràng.
              </p>
            </div>
            <button
              type="button"
              className="na-btn na-btn-outline"
              onClick={onClose}
              aria-label="Đóng hộp thoại căn cứ pháp lý"
              style={{ minWidth: 44, padding: '8px 12px' }}
            >
              <Icon name="close" size={20} />
            </button>
          </div>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 14 }}>
            {buildLegalTabs(docs.length).map((t) => {
              const active = activeTab === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setActiveTab(t.key)}
                  className={`na-modal-tab ${active ? 'is-active' : ''}`}
                  style={{ flex: '1 1 240px' }}
                >
                  <Icon name={t.icon} size={17} />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* BODY */}
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 18 }}>
          {activeTab === 'standards' && (
            <>
              <div style={{ background: '#F0FDF4', border: '1.5px solid #86EFAC', borderRadius: 14, padding: '16px 18px' }}>
                <div style={{ fontWeight: 800, fontSize: 16, color: '#14532D', marginBottom: 6 }}>
                  1. Khung Chuẩn Công lập Bộ GD&amp;ĐT (Trẻ ăn sáng tại nhà — Trưa + Bữa phụ tại trường)
                </div>
                <div style={{ fontSize: 14.5, color: '#1E293B', marginBottom: 12, lineHeight: 1.5 }}>
                  Căn cứ trực tiếp: <strong>Văn bản hợp nhất số 01/VBHN-BGDĐT ngày 13/04/2021</strong> và <strong>Thông tư số 51/2020/TT-BGDĐT ngày 31/12/2020</strong> của Bộ Giáo dục và Đào tạo.
                </div>
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', background: '#FFFFFF', borderRadius: 10, overflow: 'hidden', border: '1px solid #CBD5E1' }}>
                    <thead>
                      <tr>
                        <th style={TH_STYLE}>Nhóm độ tuổi</th>
                        <th style={TH_STYLE}>Nhu cầu cả ngày</th>
                        <th style={TH_STYLE}>Tỷ lệ &amp; Số bữa tại trường</th>
                        <th style={TH_STYLE}>Định mức Kcal tại trường</th>
                        <th style={TH_STYLE}>Tỷ lệ P – L – G pháp lý</th>
                      </tr>
                    </thead>
                    <tbody>
                      {moetRows.map((row) => (
                        <tr key={row.key}>
                          <td style={{ ...TD_STYLE, fontWeight: 800 }}>{row.label}</td>
                          <td style={TD_STYLE}>{row.fullDayRange}</td>
                          <td style={TD_STYLE}>{row.schoolShare}</td>
                          <td style={{ ...TD_STYLE, fontWeight: 800, color: '#14532D' }}>
                            {row.minCalories} – {row.maxCalories} Kcal
                          </td>
                          <td style={TD_STYLE}>
                            Đạm {row.proteinPctRange[0]}–{row.proteinPctRange[1]}% · Béo {row.fatPctRange[0]}–{row.fatPctRange[1]}% · Bột {row.carbsPctRange[0]}–{row.carbsPctRange[1]}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div style={{ background: '#F8FAFC', border: '1.5px solid #CBD5E1', borderRadius: 14, padding: '16px 18px' }}>
                <div style={{ fontWeight: 800, fontSize: 16, color: '#0F172A', marginBottom: 6 }}>
                  2. Khung Bán trú Cả ngày (Trường tổ chức thêm Bữa Sáng + Phụ sáng + Trưa + Xế &amp; Sữa)
                </div>
                <div style={{ fontSize: 14.5, color: '#1E293B', marginBottom: 12, lineHeight: 1.5 }}>
                  Căn cứ quy đổi: Cộng thêm định mức <strong>Bữa sáng (20% – 25% nhu cầu cả ngày)</strong> theo hướng dẫn phân bổ khẩu phần của <strong>Viện Dinh dưỡng Quốc gia – Bộ Y tế</strong> &amp; <strong>Quyết định 2195/QĐ-BGDĐT</strong>, đạt tổng <strong>70% – 80% nhu cầu cả ngày</strong>.
                </div>
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', background: '#FFFFFF', borderRadius: 10, overflow: 'hidden', border: '1px solid #CBD5E1' }}>
                    <thead>
                      <tr>
                        <th style={TH_STYLE}>Nhóm độ tuổi</th>
                        <th style={TH_STYLE}>Nhu cầu cả ngày</th>
                        <th style={TH_STYLE}>Cấu trúc bữa ăn tại trường</th>
                        <th style={TH_STYLE}>Định mức Kcal cả ngày tại trường</th>
                        <th style={TH_STYLE}>Tỷ lệ P – L – G khuyến nghị</th>
                      </tr>
                    </thead>
                    <tbody>
                      {fullRows.map((row) => (
                        <tr key={row.key}>
                          <td style={{ ...TD_STYLE, fontWeight: 800 }}>{row.label}</td>
                          <td style={TD_STYLE}>{row.fullDayRange}</td>
                          <td style={TD_STYLE}>{row.schoolShare}</td>
                          <td style={{ ...TD_STYLE, fontWeight: 800, color: '#14532D' }}>
                            {row.minCalories} – {row.maxCalories} Kcal
                          </td>
                          <td style={TD_STYLE}>
                            Đạm {row.proteinPctRange[0]}–{row.proteinPctRange[1]}% · Béo {row.fatPctRange[0]}–{row.fatPctRange[1]}% · Bột {row.carbsPctRange[0]}–{row.carbsPctRange[1]}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {activeTab === 'micronutrients' && (
            <div style={{ background: '#F8FAFC', border: '1.5px solid #CBD5E1', borderRadius: 14, padding: '16px 18px' }}>
              <div style={{ fontWeight: 800, fontSize: 16, color: '#14532D', marginBottom: 6 }}>
                Định mức Vi chất Thiết yếu &amp; Giới hạn Muối Natri tại Trường (Bán trú Cả ngày)
              </div>
              <div style={{ fontSize: 14.5, color: '#1E293B', marginBottom: 14, lineHeight: 1.5 }}>
                Căn cứ: <strong>Thông tư số 43/2014/TT-BYT</strong>, <strong>Quyết định 2824/QĐ-BYT</strong>, <strong>Bảng Nhu cầu Dinh dưỡng Khuyến nghị cho Người Việt Nam (Bộ Y tế – Viện Dinh dưỡng, 2016)</strong> và Khuyến nghị kiểm soát Natri của <strong>WHO</strong>.
              </div>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', background: '#FFFFFF', border: '1px solid #CBD5E1' }}>
                  <thead>
                    <tr>
                      <th style={TH_STYLE}>Khối lứa tuổi</th>
                      <th style={TH_STYLE}>Canxi (mg)</th>
                      <th style={TH_STYLE}>Sắt (mg)</th>
                      <th style={TH_STYLE}>Kẽm (mg)</th>
                      <th style={TH_STYLE}>Vitamin A (mcg)</th>
                      <th style={TH_STYLE}>Vitamin C (mg)</th>
                      <th style={TH_STYLE}>Chất xơ (g)</th>
                      <th style={TH_STYLE}>Trần Natri (mg)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {fullRows.map((row) => {
                      const m = row.micronutrientTargets || {};
                      return (
                        <tr key={row.key}>
                          <td style={{ ...TD_STYLE, fontWeight: 800 }}>{row.shortLabel}</td>
                          <td style={{ ...TD_STYLE, fontWeight: 800, color: '#14532D' }}>&ge; {m.calciumMg} mg</td>
                          <td style={TD_STYLE}>&ge; {m.ironMg} mg</td>
                          <td style={TD_STYLE}>&ge; {m.zincMg} mg</td>
                          <td style={TD_STYLE}>&ge; {m.vitaminAMcg} mcg</td>
                          <td style={TD_STYLE}>&ge; {m.vitaminCMg} mg</td>
                          <td style={TD_STYLE}>&ge; {m.fiberG} g</td>
                          <td style={{ ...TD_STYLE, color: '#92400E', fontWeight: 800 }}>&lt; {m.maxSodiumMg} mg</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div style={{ marginTop: 14, padding: '12px 14px', borderRadius: 10, background: '#F0FDF4', border: '1px solid #86EFAC', fontSize: 14, color: '#0F172A', lineHeight: 1.55 }}>
                <strong>Công thức quy đổi lượng thực phẩm mua chợ có tính Tỷ lệ thải bỏ (Bảng TPTP Việt Nam — Bộ Y tế 2017):</strong>{' '}
                <code>Khối lượng mua thực tế (Gross) = Khối lượng ăn được (Net) ÷ (1 − % Thải bỏ / 100)</code>. Ví dụ: Rau ngót thải bỏ 23%, Trứng gà thải bỏ vỏ 14%, Bí đỏ thải bỏ 18.3%.
              </div>
            </div>
          )}

          {activeTab === 'documents' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {docs.map((doc) => (
                <div
                  key={doc.code}
                  style={{
                    background: '#FFFFFF',
                    border: '1.5px solid #CBD5E1',
                    borderRadius: 12,
                    padding: '15px 18px'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 6 }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontWeight: 800, fontSize: 16, color: '#14532D' }}>
                      <Icon name="fileText" size={18} /> {doc.shortTitle || doc.fullTitle}
                    </span>
                    <span className="na-badge na-badge-slate">
                      Số hiệu: {doc.documentNumber} · {doc.issuedDate}
                    </span>
                  </div>
                  <div style={{ fontSize: 14, color: '#334155', fontWeight: 700, marginBottom: 6 }}>
                    Cơ quan ban hành: {doc.issuingAuthority}
                  </div>
                  <div style={{ fontSize: 14.5, color: '#0F172A', marginBottom: 8, lineHeight: 1.5 }}>
                    <strong>Phạm vi áp dụng:</strong> {doc.scopeApplied}
                  </div>
                  {Array.isArray(doc.keyProvisions) && doc.keyProvisions.length > 0 && (
                    <ul style={{ margin: 0, paddingLeft: 20, fontSize: 14, color: '#1E293B', lineHeight: 1.6 }}>
                      {doc.keyProvisions.map((p, idx) => (
                        <li key={idx}>{p}</li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* FOOTER */}
        <div
          style={{
            padding: '14px 24px',
            borderTop: '1.5px solid #CBD5E1',
            background: '#F8FAFC',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
            flexShrink: 0
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 14, color: '#14532D', fontWeight: 700 }}>
            <Icon name="checkCircle" size={18} /> Đáp ứng quy chuẩn kiểm tra công tác bán trú của Phòng/Sở GD&amp;ĐT và Trung tâm Y tế.
          </span>
          <button type="button" className="na-btn na-btn-primary" onClick={onClose}>
            Đã hiểu &amp; Đóng
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
