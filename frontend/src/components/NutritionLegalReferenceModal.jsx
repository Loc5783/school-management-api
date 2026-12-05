/**
 * @fileoverview Hộp thoại Hồ sơ Căn cứ Pháp lý & Định mức Dinh dưỡng Mầm non Quốc gia (`NutritionLegalReferenceModal`).
 *
 * Hiển thị minh bạch, chuẩn thanh tra toàn bộ hệ thống văn bản quy phạm pháp luật đang áp dụng cho Bếp ăn bán trú:
 * - Tab 1: Bảng đối chiếu Định mức Năng lượng Kcal & Tỷ lệ P–L–G theo 2 Khung Pháp lý (`01/VBHN-BGDĐT` vs Bán trú cả ngày có ăn sáng).
 * - Tab 2: Bảng Nhu cầu Khuyến nghị Vi chất Hằng ngày (Canxi, Sắt, Kẽm, Vitamin A, D, C, Chất xơ & Giới hạn Natri) theo Bộ Y tế.
 * - Tab 3: Danh mục 8 Văn bản Pháp quy & Quy định Kiểm thực 3 bước / Lưu mẫu 24h (`QĐ 1246/QĐ-BYT`).
 */
import { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  NUTRITION_LEGAL_DOCUMENTS_CLIENT,
  STANDARDS_BY_SCHEDULE_MODE
} from '../utils/nutritionAnalytics';
import { useModalIsolation } from '../utils/nutritionHelpers';

const TABS = [
  { key: 'standards', label: '📊 Định mức Kcal & P–L–G (2 Khung Pháp lý)' },
  { key: 'micronutrients', label: '🧬 Định mức Vi chất & Muối Natri (Bộ Y tế)' },
  { key: 'documents', label: '⚖️ 8 Văn bản Quy phạm Pháp luật' }
];

const TH_STYLE = {
  textAlign: 'left',
  padding: '10px 12px',
  background: '#FAF3DF',
  borderBottom: '1.5px solid #DFD1A7',
  color: '#21365A',
  fontWeight: 800,
  fontSize: 12,
  whiteSpace: 'nowrap'
};

const TD_STYLE = {
  padding: '10px 12px',
  borderBottom: '1px solid #EDE2C4',
  color: '#1F3422',
  fontSize: 12.5,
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
          maxWidth: 940,
          width: '96%',
          maxHeight: 'min(92dvh, 880px)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          padding: 0,
          borderRadius: 18,
          border: '1px solid #D8CA9E',
          background: '#FFFDF8'
        }}
      >
        {/* HEADER */}
        <div
          style={{
            padding: '18px 24px 14px',
            borderBottom: '1px solid #E5D8B4',
            background: 'linear-gradient(180deg, #FFFDF8 0%, #FAF3DF 100%)',
            flexShrink: 0
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
            <div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
                <span style={{ fontSize: 11, fontWeight: 800, padding: '3px 10px', borderRadius: 999, background: '#E6F5D0', color: '#1E6A34' }}>
                  ⚖️ CHUẨN PHÁP LÝ BỘ GD&ĐT · BỘ Y TẾ · VIỆN DINH DƯỠNG
                </span>
                <span style={{ fontSize: 11, fontWeight: 700, padding: '3px 10px', borderRadius: 999, background: '#FFF2CC', color: '#8A5300' }}>
                  Sẵn sàng phục vụ kiểm tra chuyên môn bán trú
                </span>
              </div>
              <h2 style={{ margin: 0, fontSize: 19, color: '#1F3422' }}>
                Hồ sơ Căn cứ Văn bản Pháp quy &amp; Định mức Dinh dưỡng Mầm non
              </h2>
              <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#4B5E47' }}>
                Toàn bộ hàm lượng dinh dưỡng 100g, định mức Kcal, tỷ lệ P–L–G, vi chất và quy trình lưu mẫu 24h trên hệ thống đều được tính toán có truy xuất nguồn văn bản Nhà nước rõ ràng.
              </p>
            </div>
            <button
              type="button"
              className="button button-secondary modal-close-btn"
              onClick={onClose}
              aria-label="Đóng hộp thoại căn cứ pháp lý"
            >
              ✕
            </button>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 14 }}>
            {TABS.map((t) => {
              const active = activeTab === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setActiveTab(t.key)}
                  style={{
                    padding: '7px 14px',
                    borderRadius: 999,
                    fontSize: 12.5,
                    fontWeight: active ? 800 : 600,
                    border: active ? '1.5px solid #237B3D' : '1px solid #DFD1A7',
                    background: active ? '#237B3D' : '#FFFDF8',
                    color: active ? '#FFFFFF' : '#21365A',
                    cursor: 'pointer'
                  }}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* BODY */}
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '18px 24px', display: 'flex', flexDirection: 'column', gap: 16 }}>
          {activeTab === 'standards' && (
            <>
              <div style={{ background: '#F4FBE8', border: '1px solid #CBE5AE', borderRadius: 14, padding: '14px 16px' }}>
                <div style={{ fontWeight: 800, fontSize: 13.5, color: '#1E6A34', marginBottom: 4 }}>
                  1. Khung Chuẩn Công lập Bộ GD&amp;ĐT (Trẻ ăn sáng tại nhà — Trưa + Bữa phụ tại trường)
                </div>
                <div style={{ fontSize: 12.5, color: '#3F543B', marginBottom: 10 }}>
                  Căn cứ trực tiếp: <strong>Văn bản hợp nhất số 01/VBHN-BGDĐT ngày 13/04/2021</strong> và <strong>Thông tư số 51/2020/TT-BGDĐT ngày 31/12/2020</strong> của Bộ Giáo dục và Đào tạo.
                </div>
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', background: '#FFFFFF', borderRadius: 10, overflow: 'hidden' }}>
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
                          <td style={{ ...TD_STYLE, fontWeight: 700 }}>{row.label}</td>
                          <td style={TD_STYLE}>{row.fullDayRange}</td>
                          <td style={TD_STYLE}>{row.schoolShare}</td>
                          <td style={{ ...TD_STYLE, fontWeight: 800, color: '#1E6A34' }}>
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

              <div style={{ background: '#FFFDF6', border: '1px solid #DFD1A7', borderRadius: 14, padding: '14px 16px' }}>
                <div style={{ fontWeight: 800, fontSize: 13.5, color: '#21365A', marginBottom: 4 }}>
                  2. Khung Bán trú Cả ngày (Trường tổ chức thêm Bữa Sáng + Phụ sáng + Trưa + Xế &amp; Sữa)
                </div>
                <div style={{ fontSize: 12.5, color: '#475569', marginBottom: 10 }}>
                  Căn cứ quy đổi: Cộng thêm định mức <strong>Bữa sáng (20% – 25% nhu cầu cả ngày)</strong> theo hướng dẫn phân bổ khẩu phần của <strong>Viện Dinh dưỡng Quốc gia – Bộ Y tế</strong> &amp; <strong>Quyết định 2195/QĐ-BGDĐT</strong>, đạt tổng <strong>70% – 80% nhu cầu cả ngày</strong>.
                </div>
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', background: '#FFFFFF', borderRadius: 10, overflow: 'hidden' }}>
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
                          <td style={{ ...TD_STYLE, fontWeight: 700 }}>{row.label}</td>
                          <td style={TD_STYLE}>{row.fullDayRange}</td>
                          <td style={TD_STYLE}>{row.schoolShare}</td>
                          <td style={{ ...TD_STYLE, fontWeight: 800, color: '#1E6A34' }}>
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
            <div style={{ background: '#FFFDF8', border: '1px solid #DFD1A7', borderRadius: 14, padding: '14px 16px' }}>
              <div style={{ fontWeight: 800, fontSize: 13.5, color: '#1E6A34', marginBottom: 4 }}>
                Định mức Vi chất Thiết yếu &amp; Giới hạn Muối Natri tại Trường (Bán trú Cả ngày)
              </div>
              <div style={{ fontSize: 12.5, color: '#475569', marginBottom: 12 }}>
                Căn cứ: <strong>Thông tư số 43/2014/TT-BYT</strong>, <strong>Quyết định 2824/QĐ-BYT</strong>, <strong>Bảng Nhu cầu Dinh dưỡng Khuyến nghị cho Người Việt Nam (Bộ Y tế – Viện Dinh dưỡng, 2016)</strong> và Khuyến nghị kiểm soát Natri của <strong>WHO</strong>.
              </div>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', background: '#FFFFFF' }}>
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
                          <td style={{ ...TD_STYLE, fontWeight: 700 }}>{row.shortLabel}</td>
                          <td style={{ ...TD_STYLE, fontWeight: 700, color: '#1E6A34' }}>&ge; {m.calciumMg} mg</td>
                          <td style={TD_STYLE}>&ge; {m.ironMg} mg</td>
                          <td style={TD_STYLE}>&ge; {m.zincMg} mg</td>
                          <td style={TD_STYLE}>&ge; {m.vitaminAMcg} mcg</td>
                          <td style={TD_STYLE}>&ge; {m.vitaminCMg} mg</td>
                          <td style={TD_STYLE}>&ge; {m.fiberG} g</td>
                          <td style={{ ...TD_STYLE, color: '#B45309', fontWeight: 700 }}>&lt; {m.maxSodiumMg} mg</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div style={{ marginTop: 12, padding: '10px 12px', borderRadius: 10, background: '#F4FBE8', border: '1px solid #CBE5AE', fontSize: 12, color: '#1F3422' }}>
                💡 <strong>Công thức quy đổi lượng thực phẩm mua chợ có tính Tỷ lệ thải bỏ (Bảng TPTP Việt Nam — Bộ Y tế 2017):</strong>{' '}
                <code>Khối lượng mua thực tế (Gross) = Khối lượng ăn được (Net) ÷ (1 − % Thải bỏ / 100)</code>. Ví dụ: Rau ngót thải bỏ 23%, Trứng gà thải bỏ vỏ 14%, Bí đỏ thải bỏ 18.3%.
              </div>
            </div>
          )}

          {activeTab === 'documents' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {docs.map((doc) => (
                <div
                  key={doc.code}
                  style={{
                    background: '#FFFFFF',
                    border: '1px solid #DFD1A7',
                    borderRadius: 12,
                    padding: '12px 15px'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 4 }}>
                    <span style={{ fontWeight: 800, fontSize: 13.5, color: '#1E6A34' }}>
                      📜 {doc.shortTitle || doc.fullTitle}
                    </span>
                    <span style={{ fontSize: 11.5, fontWeight: 700, padding: '2px 9px', borderRadius: 999, background: '#FAF3DF', color: '#21365A', border: '1px solid #DFD1A7' }}>
                      Số hiệu: {doc.documentNumber} · {doc.issuedDate}
                    </span>
                  </div>
                  <div style={{ fontSize: 12, color: '#58677E', fontWeight: 600, marginBottom: 6 }}>
                    Cơ quan ban hành: {doc.issuingAuthority}
                  </div>
                  <div style={{ fontSize: 12.5, color: '#1F3422', marginBottom: 6 }}>
                    <strong>Phạm vi áp dụng:</strong> {doc.scopeApplied}
                  </div>
                  {Array.isArray(doc.keyProvisions) && doc.keyProvisions.length > 0 && (
                    <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, color: '#334155', lineHeight: 1.55 }}>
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
            padding: '12px 24px',
            borderTop: '1px solid #E5D8B4',
            background: '#FAF3DF',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
            flexShrink: 0
          }}
        >
          <span style={{ fontSize: 12, color: '#465B43', fontWeight: 600 }}>
            ✅ Đáp ứng quy chuẩn kiểm tra công tác bán trú của Phòng/Sở GD&amp;ĐT và Trung tâm Y tế.
          </span>
          <button type="button" className="button button-primary" onClick={onClose}>
            Đã hiểu &amp; Đóng
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

