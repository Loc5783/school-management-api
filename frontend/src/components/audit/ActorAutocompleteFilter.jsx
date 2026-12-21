import { useEffect, useMemo, useRef, useState } from 'react';
import { matchesVietnameseKeyword } from '../../utils/vietnameseSearch';

/**
 * @fileoverview [P2-11] Ô tìm kiếm có gợi ý (Autocomplete) cho bộ lọc "Chọn đích danh người thao tác"
 * trong Nhật ký hoạt động — thay thế thẻ `<select>` đổ thẳng hàng trăm tài khoản.
 *
 * @param {{
 *   actors: Array<{ _id: string, fullName?: string, username?: string, role?: string, roleLabel?: string }>,
 *   selectedActorId: string,
 *   onSelectActor: (actorId: string) => void,
 *   resolveRoleLabel: (role?: string, roleLabel?: string) => string
 * }} props
 */
export default function ActorAutocompleteFilter({
  actors = [],
  selectedActorId = '',
  onSelectActor,
  resolveRoleLabel
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrapRef = useRef(null);

  const selectedActor = useMemo(
    () => actors.find((a) => String(a._id) === String(selectedActorId)) || null,
    [actors, selectedActorId]
  );

  const suggestions = useMemo(() => {
    const list = query.trim()
      ? actors.filter((a) =>
          matchesVietnameseKeyword(query, [
            a.fullName,
            a.username,
            resolveRoleLabel ? resolveRoleLabel(a.role, a.roleLabel) : a.roleLabel
          ])
        )
      : actors;
    return list.slice(0, 25);
  }, [actors, query, resolveRoleLabel]);

  useEffect(() => {
    if (!open) return undefined;
    const handleOutside = (e) => {
      if (!wrapRef.current?.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const displayValue = open
    ? query
    : selectedActor
      ? `${selectedActor.fullName || selectedActor.username || 'Tài khoản'} — ${
          resolveRoleLabel ? resolveRoleLabel(selectedActor.role, selectedActor.roleLabel) : ''
        }`
      : '';

  return (
    <div ref={wrapRef} style={{ position: 'relative', width: '100%' }}>
      <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
        <input
          type="text"
          value={displayValue}
          placeholder={`Gõ tìm tên hoặc @tài khoản (${actors.length} người)...`}
          aria-label="Chọn đích danh người thao tác"
          aria-expanded={open}
          autoComplete="off"
          onFocus={() => {
            setQuery('');
            setOpen(true);
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            if (!open) setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setOpen(false);
            }
          }}
          style={{ paddingRight: selectedActorId ? 34 : 12, width: '100%' }}
        />
        {selectedActorId && (
          <button
            type="button"
            aria-label="Xóa lọc người thao tác"
            title="Xem lại tất cả người thao tác"
            onClick={() => {
              setQuery('');
              setOpen(false);
              onSelectActor('');
            }}
            style={{
              position: 'absolute',
              right: 8,
              width: 22,
              height: 22,
              borderRadius: '50%',
              border: 0,
              background: '#EAE0C8',
              color: '#334155',
              fontSize: 12,
              fontWeight: 800,
              cursor: 'pointer',
              display: 'inline-grid',
              placeItems: 'center'
            }}
          >
            ✕
          </button>
        )}
      </div>

      {open && (
        <div
          role="listbox"
          style={{
            position: 'absolute',
            top: 'calc(100% + 4px)',
            left: 0,
            right: 0,
            zIndex: 60,
            maxHeight: 260,
            overflowY: 'auto',
            borderRadius: 12,
            border: '1px solid #D9CCB0',
            background: '#FFFDF8',
            boxShadow: '0 14px 30px rgba(24, 45, 32, 0.16)',
            padding: 6
          }}
        >
          <button
            type="button"
            role="option"
            aria-selected={!selectedActorId}
            onClick={() => {
              setQuery('');
              setOpen(false);
              onSelectActor('');
            }}
            style={{
              width: '100%',
              textAlign: 'left',
              padding: '8px 10px',
              border: 0,
              borderRadius: 8,
              background: !selectedActorId ? '#EFFBD9' : 'transparent',
              color: '#14532D',
              fontWeight: 700,
              fontSize: 13,
              cursor: 'pointer'
            }}
          >
            Tất cả tài khoản ({actors.length})
          </button>
          {suggestions.length === 0 ? (
            <div style={{ padding: '10px 10px', fontSize: 12.5, color: '#64748B', textAlign: 'center' }}>
              Không tìm thấy tài khoản khớp từ khóa.
            </div>
          ) : (
            suggestions.map((actor) => {
              const active = String(actor._id) === String(selectedActorId);
              const roleText = resolveRoleLabel ? resolveRoleLabel(actor.role, actor.roleLabel) : actor.roleLabel;
              return (
                <button
                  key={actor._id}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onClick={() => {
                    setQuery('');
                    setOpen(false);
                    onSelectActor(String(actor._id));
                  }}
                  style={{
                    width: '100%',
                    textAlign: 'left',
                    padding: '8px 10px',
                    border: 0,
                    borderRadius: 8,
                    background: active ? '#EFFBD9' : 'transparent',
                    color: '#1E293B',
                    fontSize: 13,
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 2
                  }}
                >
                  <strong>
                    {actor.fullName || actor.username}
                    {actor.username ? ` (@${actor.username})` : ''}
                  </strong>
                  <small style={{ color: '#475569', fontSize: 11.5 }}>{roleText}</small>
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
