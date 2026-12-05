import { memo, useMemo } from 'react';
import { evaluateMacroBalanceClient } from '../utils/nutritionAnalytics';

/**
 * Biểu đồ & Thẻ hiển thị hàm lượng dinh dưỡng (Kcal · Đạm P · Béo L · Tinh bột G · Vi chất)
 * kèm thanh cân đối tỷ lệ sinh năng lượng P:L:G và trích dẫn Văn bản Pháp lý Nhà nước.
 */
const NutritionBalanceWidget = ({
  nutrition = {},
  targetGroup = 'preschool',
  mealScheduleMode = 'full_boarding_breakfast',
  mode = 'daily',
  variant = 'detailed',
  title = '',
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
    standard,
    legalCitation,
    status,
    statusLabel
  } = evalData;

  const badgeTone = status === 'balanced'
    ? { bg: '#E6F5D0', color: '#1E6A34', border: '#AEDD7A' }
    : status === 'empty'
      ? { bg: '#FAF2DD', color: '#6E7A67', border: '#E4D8B4' }
      : { bg: '#FFF2CC', color: '#9A5B00', border: '#F5CA69' };

  if (variant === 'compact') {
    return (
      <div
        style={{
          background: 'linear-gradient(180deg, #FFFDF6 0%, #FAF2DD 100%)',
          border: '1px solid #E4D8B4',
          borderRadius: 10,
          padding: '8px 10px',
          display: 'flex',
          flexDirection: 'column',
          gap: 6
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <span style={{ fontWeight: 800, fontSize: 12.5, color: '#1E6A34' }}>
            ⚡ {calories} Kcal
          </span>
          <div style={{ display: 'flex', gap: 6, fontSize: 11.5, color: '#21365A', fontWeight: 600 }}>
            <span title="Chất đạm (Protein)">Đạm {protein}g</span>
            <span style={{ color: '#C5B78F' }}>•</span>
            <span title="Chất béo (Lipid)">Béo {fat}g</span>
            <span style={{ color: '#C5B78F' }}>•</span>
            <span title="Tinh bột (Glucid)">Bột {carbs}g</span>
          </div>
        </div>

        <div
          title={`Tỷ lệ năng lượng — Đạm ${proteinPct}% : Béo ${fatPct}% : Tinh bột ${carbsPct}%`}
          style={{
            height: 7,
            borderRadius: 999,
            background: '#EFE5C8',
            overflow: 'hidden',
            display: 'flex'
          }}
        >
          {calories > 0 && (
            <>
              <div style={{ width: `${proteinPct}%`, background: '#237B3D', transition: 'width 0.25s ease' }} />
              <div style={{ width: `${fatPct}%`, background: '#F59E0B', transition: 'width 0.25s ease' }} />
              <div style={{ width: `${carbsPct}%`, background: '#74CC2B', transition: 'width 0.25s ease' }} />
            </>
          )}
        </div>

        {calories > 0 && (
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10.5, color: '#58677E', gap: 6, flexWrap: 'wrap' }}>
            <span>P {proteinPct}% · L {fatPct}% · G {carbsPct}%</span>
            {hasMicros && mode === 'dish' && (
              <span style={{ color: '#1E6A34', fontWeight: 700 }}>
                Ca {calciumMg}mg · Fe {ironMg}mg
              </span>
            )}
            {mode === 'daily' && (
              <span style={{ color: status === 'balanced' ? '#1E6A34' : '#9A5B00', fontWeight: 700 }}>
                {status === 'balanced' ? '✓ Chuẩn Pháp lý' : `Mục tiêu ${standard.minCalories}–${standard.maxCalories} Kcal`}
              </span>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      style={{
        background: 'linear-gradient(180deg, #FFFDF6 0%, #FBF3DF 100%)',
        border: '1px solid #DFD1A7',
        borderRadius: 14,
        padding: '12px 14px',
        boxShadow: '0 2px 8px rgba(33, 54, 90, 0.04)'
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
        <div>
          {title && (
            <div style={{ fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.03em', color: '#5C6F56', marginBottom: 2 }}>
              {title}
            </div>
          )}
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 20, fontWeight: 800, color: '#1E6A34' }}>
              {calories} <span style={{ fontSize: 13, fontWeight: 700 }}>Kcal</span>
            </span>
            {mode === 'daily' && (
              <span style={{ fontSize: 12, color: '#58677E' }}>
                / ngày ({standard.shortLabel}: {standard.minCalories}–{standard.maxCalories} Kcal)
              </span>
            )}
          </div>
        </div>

        <span
          style={{
            padding: '4px 10px',
            borderRadius: 999,
            fontSize: 11.5,
            fontWeight: 700,
            background: badgeTone.bg,
            color: badgeTone.color,
            border: `1px solid ${badgeTone.border}`
          }}
        >
          {statusLabel}
        </span>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(112px, 1fr))',
          gap: 8,
          marginBottom: 10
        }}
      >
        <div style={{ background: '#FFFDF8', border: '1px solid #E3D7B6', borderRadius: 10, padding: '7px 10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: '#58677E', fontWeight: 600 }}>
            <span style={{ width: 8, height: 8, borderRadius: 99, background: '#237B3D', display: 'inline-block' }} />
            Chất đạm (P)
          </div>
          <div style={{ fontSize: 15, fontWeight: 800, color: '#21365A', marginTop: 2 }}>
            {protein}g <span style={{ fontSize: 11.5, fontWeight: 600, color: '#237B3D' }}>({proteinPct}%)</span>
          </div>
        </div>

        <div style={{ background: '#FFFDF8', border: '1px solid #E3D7B6', borderRadius: 10, padding: '7px 10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: '#58677E', fontWeight: 600 }}>
            <span style={{ width: 8, height: 8, borderRadius: 99, background: '#F59E0B', display: 'inline-block' }} />
            Chất béo (L)
          </div>
          <div style={{ fontSize: 15, fontWeight: 800, color: '#21365A', marginTop: 2 }}>
            {fat}g <span style={{ fontSize: 11.5, fontWeight: 600, color: '#B45309' }}>({fatPct}%)</span>
          </div>
        </div>

        <div style={{ background: '#FFFDF8', border: '1px solid #E3D7B6', borderRadius: 10, padding: '7px 10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: '#58677E', fontWeight: 600 }}>
            <span style={{ width: 8, height: 8, borderRadius: 99, background: '#74CC2B', display: 'inline-block' }} />
            Tinh bột (G)
          </div>
          <div style={{ fontSize: 15, fontWeight: 800, color: '#21365A', marginTop: 2 }}>
            {carbs}g <span style={{ fontSize: 11.5, fontWeight: 600, color: '#3F8618' }}>({carbsPct}%)</span>
          </div>
        </div>
      </div>

      {hasMicros && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
          <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 999, background: '#F0FDF4', border: '1px solid #BBF7D0', color: '#166534' }}>
            🦴 Canxi: {calciumMg} mg
          </span>
          <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 999, background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B' }}>
            🩸 Sắt: {ironMg} mg
          </span>
          <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 999, background: '#ECFDF5', border: '1px solid #A7F3D0', color: '#065F46' }}>
            🥬 Chất xơ: {fiber} g
          </span>
          {vitaminAMcg > 0 && (
            <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 999, background: '#FFFBEB', border: '1px solid #FDE68A', color: '#92400E' }}>
              👁️ Vit A: {vitaminAMcg} mcg
            </span>
          )}
          {vitaminCMg > 0 && (
            <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 999, background: '#FFF7ED', border: '1px solid #FED7AA', color: '#9A3412' }}>
              🍊 Vit C: {vitaminCMg} mg
            </span>
          )}
        </div>
      )}

      <div>
        <div
          style={{
            height: 10,
            borderRadius: 999,
            background: '#EDE2C2',
            overflow: 'hidden',
            display: 'flex'
          }}
        >
          {calories > 0 && (
            <>
              <div style={{ width: `${proteinPct}%`, background: '#237B3D', transition: 'width 0.25s ease' }} title={`Đạm: ${proteinPct}%`} />
              <div style={{ width: `${fatPct}%`, background: '#F59E0B', transition: 'width 0.25s ease' }} title={`Béo: ${fatPct}%`} />
              <div style={{ width: `${carbsPct}%`, background: '#74CC2B', transition: 'width 0.25s ease' }} title={`Tinh bột: ${carbsPct}%`} />
            </>
          )}
        </div>
        {mode === 'daily' && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11, color: '#6A7686', marginTop: 6, flexWrap: 'wrap', gap: 6 }}>
            <span>
              Chuẩn P:L:G: Đạm {standard.proteinPctRange[0]}–{standard.proteinPctRange[1]}% · Béo {standard.fatPctRange[0]}–{standard.fatPctRange[1]}% · Bột {standard.carbsPctRange[0]}–{standard.carbsPctRange[1]}%
            </span>
            {showLegalFooter && (
              onOpenLegalReference ? (
                <button
                  type="button"
                  onClick={onOpenLegalReference}
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    color: '#1E6A34',
                    fontWeight: 700,
                    fontSize: 11,
                    cursor: 'pointer',
                    textDecoration: 'underline'
                  }}
                >
                  ⚖️ {legalCitation}
                </button>
              ) : (
                <span style={{ color: '#1E6A34', fontWeight: 700 }}>
                  ⚖️ {legalCitation}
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
