import { memo, useMemo } from 'react';
import Icon from './Icon';
import { evaluateMacroBalanceClient } from '../utils/nutritionAnalytics';

/**
 * Biểu đồ & Thẻ hiển thị hàm lượng dinh dưỡng (Kcal · Đạm P · Béo L · Tinh bột G · Vi chất)
 * Thiết kế độ tương phản cao (WCAG AAA) & cỡ chữ rõ nét cho người lớn tuổi / cận thị.
 */
const NutritionBalanceWidget = ({
  nutrition = {},
  targetGroup = 'preschool',
  mealScheduleMode = 'full_boarding_breakfast',
  mode = 'daily',
  variant = 'detailed',
  title = '',
  outOfRangeDaysCount = 0,
  showLegalFooter = true,
  onOpenLegalReference = null
}) => {
  const rawCal = nutrition?.calories;
  const rawP = nutrition?.protein;
  const rawF = nutrition?.fat;
  const rawC = nutrition?.carbs;
  const calciumMg = Math.round((Number(nutrition?.calciumMg) || 0) * 10) / 10;
  const ironMg = Math.round((Number(nutrition?.ironMg) || 0) * 10) / 10;
  const fiber = Math.round((Number(nutrition?.fiber) || 0) * 10) / 10;
  const vitaminAMcg = Math.round(Number(nutrition?.vitaminAMcg) || 0);
  const vitaminCMg = Math.round((Number(nutrition?.vitaminCMg) || 0) * 10) / 10;
  const hasMicros = calciumMg > 0 || ironMg > 0 || fiber > 0;

  const evalData = useMemo(
    () =>
      evaluateMacroBalanceClient(
        { calories: rawCal, protein: rawP, fat: rawF, carbs: rawC },
        targetGroup,
        mode,
        mealScheduleMode
      ),
    [rawCal, rawP, rawF, rawC, targetGroup, mode, mealScheduleMode]
  );

  const {
    calories,
    protein,
    fat,
    carbs,
    proteinPct,
    fatPct,
    carbsPct,
    deviations = [],
    standard,
    legalCitation,
    status,
    statusLabel
  } = evalData;

  const hasDeviations = mode === 'daily' && deviations.length > 0;
  const hasDailyOutliersInWeek = mode === 'daily' && !hasDeviations && outOfRangeDaysCount > 0;
  const effectiveStatusLabel = hasDailyOutliersInWeek
    ? `TB tuần trong khoảng khuyến nghị · Còn ${outOfRangeDaysCount} ngày lệch chỉ số`
    : statusLabel;

  const badgeTone = status === 'balanced' && !hasDailyOutliersInWeek
    ? { bg: '#DCFCE7', color: '#14532D', border: '#86EFAC' }
    : status === 'empty'
      ? { bg: '#F1F5F9', color: '#334155', border: '#CBD5E1' }
      : { bg: '#FEF3C7', color: '#78350F', border: '#FCD34D' };

  const isMetricOff = (metricKey) => deviations.some((d) => d.metric === metricKey);

  if (variant === 'compact') {
    return (
      <div
        style={{
          background: hasDeviations ? '#FFFBEB' : '#F8FAFC',
          border: hasDeviations ? '1.5px solid #F59E0B' : '1.5px solid #CBD5E1',
          borderRadius: 10,
          padding: '10px 12px',
          display: 'flex',
          flexDirection: 'column',
          gap: 7
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              fontWeight: 800,
              fontSize: 15,
              color: isMetricOff('calories') ? '#B45309' : '#14532D'
            }}
          >
            <Icon name={isMetricOff('calories') ? 'alertTriangle' : 'zap'} size={16} /> {calories} Kcal
          </span>
          <div style={{ display: 'flex', gap: 8, fontSize: 13.5, color: '#0F172A', fontWeight: 700 }}>
            <span title="Chất đạm (Protein)" style={{ color: isMetricOff('protein') ? '#B45309' : undefined }}>Đạm {protein}g</span>
            <span style={{ color: '#64748B' }}>•</span>
            <span title="Chất béo (Lipid)" style={{ color: isMetricOff('fat') ? '#B45309' : undefined }}>Béo {fat}g</span>
            <span style={{ color: '#64748B' }}>•</span>
            <span title="Tinh bột (Glucid)" style={{ color: isMetricOff('carbs') ? '#B45309' : undefined }}>Bột {carbs}g</span>
          </div>
        </div>

        <div
          title={`Tỷ lệ năng lượng — Đạm ${proteinPct}% : Béo ${fatPct}% : Tinh bột ${carbsPct}%`}
          style={{
            height: 9,
            borderRadius: 999,
            background: '#E2E8F0',
            overflow: 'hidden',
            display: 'flex'
          }}
        >
          {calories > 0 && (
            <>
              <div style={{ width: `${proteinPct}%`, background: '#15803D', transition: 'width 0.25s ease' }} />
              <div style={{ width: `${fatPct}%`, background: '#D97706', transition: 'width 0.25s ease' }} />
              <div style={{ width: `${carbsPct}%`, background: '#2563EB', transition: 'width 0.25s ease' }} />
            </>
          )}
        </div>

        {calories > 0 && (
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: '#334155', fontWeight: 600, gap: 6, flexWrap: 'wrap' }}>
            <span>Tỷ lệ P {proteinPct}% · L {fatPct}% · G {carbsPct}%</span>
            {hasMicros && mode === 'dish' && (
              <span style={{ color: '#14532D', fontWeight: 800 }}>
                Canxi {calciumMg}mg · Sắt {ironMg}mg
              </span>
            )}
            {mode === 'daily' && (
              <span style={{ color: status === 'balanced' ? '#14532D' : '#92400E', fontWeight: 800 }}>
                {status === 'balanced'
                  ? 'Trong khoảng khuyến nghị'
                  : `Khuyến nghị ${standard.minCalories}–${standard.maxCalories} Kcal`}
              </span>
            )}
          </div>
        )}

        {hasDeviations && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
            {deviations.map((dev) => (
              <span
                key={dev.metric}
                style={{
                  fontSize: 12,
                  fontWeight: 800,
                  padding: '2px 8px',
                  borderRadius: 999,
                  background: '#FEF3C7',
                  color: '#92400E',
                  border: '1px solid #F59E0B'
                }}
              >
                ⚠ {dev.badgeText}
              </span>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      style={{
        background: '#FFFFFF',
        border: '1.5px solid #CBD5E1',
        borderRadius: 14,
        padding: '14px 16px',
        boxShadow: '0 2px 8px rgba(15, 23, 42, 0.04)'
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
        <div>
          {title && (
            <div style={{ fontSize: 13, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.02em', color: '#334155', marginBottom: 3 }}>
              {title}
            </div>
          )}
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 22, fontWeight: 800, color: '#14532D' }}>
              {calories} <span style={{ fontSize: 15, fontWeight: 700 }}>Kcal</span>
            </span>
            {mode === 'daily' && (
              <span style={{ fontSize: 14, color: '#1E293B', fontWeight: 600 }}>
                / ngày ({standard.shortLabel}: {standard.minCalories}–{standard.maxCalories} Kcal)
              </span>
            )}
          </div>
        </div>

        <span
          style={{
            padding: '5px 12px',
            borderRadius: 999,
            fontSize: 13.5,
            fontWeight: 800,
            background: badgeTone.bg,
            color: badgeTone.color,
            border: `1.5px solid ${badgeTone.border}`
          }}
        >
          {effectiveStatusLabel}
        </span>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
          gap: 10,
          marginBottom: 12
        }}
      >
        <div style={{ background: '#F8FAFC', border: '1px solid #CBD5E1', borderRadius: 10, padding: '9px 12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 13.5, color: '#1E293B', fontWeight: 700 }}>
            <span style={{ width: 10, height: 10, borderRadius: 99, background: '#15803D', display: 'inline-block' }} />
            Chất đạm (P)
          </div>
          <div style={{ fontSize: 17, fontWeight: 800, color: '#0F172A', marginTop: 3 }}>
            {protein}g <span style={{ fontSize: 13.5, fontWeight: 700, color: '#14532D' }}>({proteinPct}%)</span>
          </div>
        </div>

        <div style={{ background: '#F8FAFC', border: '1px solid #CBD5E1', borderRadius: 10, padding: '9px 12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 13.5, color: '#1E293B', fontWeight: 700 }}>
            <span style={{ width: 10, height: 10, borderRadius: 99, background: '#D97706', display: 'inline-block' }} />
            Chất béo (L)
          </div>
          <div style={{ fontSize: 17, fontWeight: 800, color: '#0F172A', marginTop: 3 }}>
            {fat}g <span style={{ fontSize: 13.5, fontWeight: 700, color: '#92400E' }}>({fatPct}%)</span>
          </div>
        </div>

        <div style={{ background: '#F8FAFC', border: '1px solid #CBD5E1', borderRadius: 10, padding: '9px 12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 13.5, color: '#1E293B', fontWeight: 700 }}>
            <span style={{ width: 10, height: 10, borderRadius: 99, background: '#2563EB', display: 'inline-block' }} />
            Tinh bột (G)
          </div>
          <div style={{ fontSize: 17, fontWeight: 800, color: '#0F172A', marginTop: 3 }}>
            {carbs}g <span style={{ fontSize: 13.5, fontWeight: 700, color: '#1E40AF' }}>({carbsPct}%)</span>
          </div>
        </div>
      </div>

      {hasMicros && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
          <span style={{ fontSize: 13, fontWeight: 700, padding: '4px 10px', borderRadius: 999, background: '#DCFCE7', border: '1px solid #86EFAC', color: '#14532D' }}>
            Canxi: {calciumMg} mg
          </span>
          <span style={{ fontSize: 13, fontWeight: 700, padding: '4px 10px', borderRadius: 999, background: '#FEE2E2', border: '1px solid #FCA5A5', color: '#7F1D1D' }}>
            Sắt: {ironMg} mg
          </span>
          <span style={{ fontSize: 13, fontWeight: 700, padding: '4px 10px', borderRadius: 999, background: '#E0F2FE', border: '1px solid #7DD3FC', color: '#0C4A6E' }}>
            Chất xơ: {fiber} g
          </span>
          {vitaminAMcg > 0 && (
            <span style={{ fontSize: 13, fontWeight: 700, padding: '4px 10px', borderRadius: 999, background: '#FEF3C7', border: '1px solid #FCD34D', color: '#78350F' }}>
              Vitamin A: {vitaminAMcg} mcg
            </span>
          )}
          {vitaminCMg > 0 && (
            <span style={{ fontSize: 13, fontWeight: 700, padding: '4px 10px', borderRadius: 999, background: '#FFEDD5', border: '1px solid #FDBA74', color: '#7C2D12' }}>
              Vitamin C: {vitaminCMg} mg
            </span>
          )}
        </div>
      )}

      <div>
        <div
          style={{
            height: 11,
            borderRadius: 999,
            background: '#E2E8F0',
            overflow: 'hidden',
            display: 'flex'
          }}
        >
          {calories > 0 && (
            <>
              <div style={{ width: `${proteinPct}%`, background: '#15803D', transition: 'width 0.25s ease' }} title={`Đạm: ${proteinPct}%`} />
              <div style={{ width: `${fatPct}%`, background: '#D97706', transition: 'width 0.25s ease' }} title={`Béo: ${fatPct}%`} />
              <div style={{ width: `${carbsPct}%`, background: '#2563EB', transition: 'width 0.25s ease' }} title={`Tinh bột: ${carbsPct}%`} />
            </>
          )}
        </div>
        {mode === 'daily' && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13.5, color: '#1E293B', fontWeight: 600, marginTop: 8, flexWrap: 'wrap', gap: 8 }}>
            <span>
              Chuẩn P:L:G — Đạm {standard.proteinPctRange[0]}–{standard.proteinPctRange[1]}% · Béo {standard.fatPctRange[0]}–{standard.fatPctRange[1]}% · Bột {standard.carbsPctRange[0]}–{standard.carbsPctRange[1]}%
            </span>
            {showLegalFooter && (
              onOpenLegalReference ? (
                <button
                  type="button"
                  onClick={onOpenLegalReference}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    color: '#14532D',
                    fontWeight: 800,
                    fontSize: 13.5,
                    cursor: 'pointer',
                    textDecoration: 'underline'
                  }}
                >
                  <Icon name="scale" size={15} /> {legalCitation}
                </button>
              ) : (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: '#14532D', fontWeight: 800 }}>
                  <Icon name="scale" size={15} /> {legalCitation}
                </span>
              )
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default memo(NutritionBalanceWidget);
