'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Layers, Plus, Save, X, CheckCircle2, ExternalLink } from 'lucide-react';

interface GroupOption {
  id: string;
  name: string;
  slug: string;
  memberCount: number;
}

interface MembershipState {
  model: string;
  series: string;
  autoLabel: string;
  customLabel: string;
  groupIds: string[];
  availableGroups: GroupOption[];
}

export default function ProductConfigGroupPicker({ productId }: { productId?: string | null }) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [selectedAddId, setSelectedAddId] = useState('');
  const [statusMsg, setStatusMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [state, setState] = useState<MembershipState>({
    model: '',
    series: '',
    autoLabel: '',
    customLabel: '',
    groupIds: [],
    availableGroups: [],
  });

  useEffect(() => {
    if (!productId) return;
    const controller = new AbortController();
    setLoading(true);
    fetch(`/api/admin/products/${encodeURIComponent(productId)}/groups`, {
      credentials: 'same-origin',
      signal: controller.signal,
    })
      .then(async res => {
        const json = await res.json();
        if (!res.ok || !json?.success) throw new Error(json?.error || 'Không tải được nhóm cấu hình.');
        const data = json.data;
        setState({
          model: data.model || '',
          series: data.series || '',
          autoLabel: data.autoLabel || '',
          customLabel: data.customLabel || '',
          groupIds: Array.isArray(data.groupIds) ? data.groupIds : [],
          availableGroups: Array.isArray(data.availableGroups) ? data.availableGroups : [],
        });
      })
      .catch(err => {
        if (!controller.signal.aborted) {
          setStatusMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Lỗi tải nhóm cấu hình.' });
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [productId]);

  if (!productId) {
    return (
      <section className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3 text-xs text-slate-600">
        Lưu sản phẩm trước để gắn vào <strong>Nhóm cấu hình liên kết</strong>.
      </section>
    );
  }

  const assignedGroups = state.groupIds
    .map(id => state.availableGroups.find(g => g.id === id))
    .filter((g): g is GroupOption => Boolean(g));

  const unassignedGroups = state.availableGroups.filter(g => !state.groupIds.includes(g.id));

  const handleAddExisting = () => {
    if (!selectedAddId || state.groupIds.includes(selectedAddId)) return;
    setState(prev => ({ ...prev, groupIds: [...prev.groupIds, selectedAddId] }));
    setSelectedAddId('');
    setStatusMsg(null);
  };

  const handleRemoveGroup = (gid: string) => {
    setState(prev => ({ ...prev, groupIds: prev.groupIds.filter(id => id !== gid) }));
    setStatusMsg(null);
  };

  const handleCreateQuickGroup = async () => {
    const trimmed = newGroupName.trim();
    if (!trimmed) return;
    setCreatingGroup(true);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/admin/product-groups', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmed, members: [{ productId }] }),
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || 'Không tạo được nhóm mới.');
      const created = json.data;
      setState(prev => ({
        ...prev,
        groupIds: prev.groupIds.includes(created.id) ? prev.groupIds : [...prev.groupIds, created.id],
        availableGroups: [
          ...prev.availableGroups,
          { id: created.id, name: created.name, slug: created.slug, memberCount: 1 },
        ].sort((a, b) => a.name.localeCompare(b.name)),
      }));
      setNewGroupName('');
      setStatusMsg({ kind: 'ok', text: `Đã tạo và gắn vào nhóm "${created.name}".` });
    } catch (err) {
      setStatusMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Lỗi tạo nhóm.' });
    } finally {
      setCreatingGroup(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setStatusMsg(null);
    try {
      const res = await fetch(`/api/admin/products/${encodeURIComponent(productId)}/groups`, {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          groupIds: state.groupIds,
          customLabel: state.customLabel.trim() || null,
          series: state.series.trim() || null,
          model: state.model.trim() || null,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || 'Không lưu được liên kết nhóm.');
      setStatusMsg({ kind: 'ok', text: 'Đã lưu liên kết nhóm cấu hình & thông tin dòng máy.' });
    } catch (err) {
      setStatusMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Lỗi lưu nhóm cấu hình.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      aria-label="Liên kết nhóm cấu hình"
      className="rounded-xl border border-blue-200/80 bg-blue-50/30 p-3.5 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
          <Layers className="w-4 h-4 text-blue-600" />
          Liên kết Nhóm Cấu Hình &amp; Dòng Máy
        </span>
        <Link
          href="/admin/product-groups"
          target="_blank"
          className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:underline"
        >
          Quản lý tất cả nhóm <ExternalLink className="w-3 h-3" />
        </Link>
      </div>

      {loading ? (
        <div className="text-xs text-slate-500 py-2">Đang tải thông tin nhóm cấu hình...</div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-slate-700 block">
                Dòng máy chuẩn (Series)
              </label>
              <input
                type="text"
                value={state.series}
                onChange={e => setState(prev => ({ ...prev, series: e.target.value }))}
                placeholder="VD: Lenovo LOQ 15IRH11E, Legion 5 2021 R7000P"
                className="matrix-input-cell w-full bg-white"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-slate-700 block">
                Mã hãng / Part No. (Model)
              </label>
              <input
                type="text"
                value={state.model}
                onChange={e => setState(prev => ({ ...prev, model: e.target.value }))}
                placeholder="VD: 83Y9005TVN, FX607VJG TU458W"
                className="matrix-input-cell w-full bg-white font-mono"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] font-semibold text-slate-700 block">
              Thuộc các nhóm cấu hình ({assignedGroups.length} nhóm — 1 SP có thể thuộc nhiều nhóm)
            </label>
            <div className="flex flex-wrap gap-1.5 min-h-[38px] p-2 rounded-lg border border-slate-200 bg-white">
              {assignedGroups.length === 0 ? (
                <span className="text-xs text-slate-400">Chưa gắn vào nhóm nào.</span>
              ) : (
                assignedGroups.map(g => (
                  <span
                    key={g.id}
                    className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-semibold text-blue-900"
                  >
                    {g.name}
                    <button
                      type="button"
                      onClick={() => handleRemoveGroup(g.id)}
                      className="hover:text-rose-600 cursor-pointer"
                      aria-label={`Gỡ khỏi nhóm ${g.name}`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <select
                value={selectedAddId}
                onChange={e => setSelectedAddId(e.target.value)}
                className="matrix-input-cell flex-1 min-w-[200px] bg-white"
              >
                <option value="">-- Chọn nhóm có sẵn để thêm --</option>
                {unassignedGroups.map(g => (
                  <option key={g.id} value={g.id}>
                    {g.name} ({g.memberCount} SP)
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!selectedAddId}
                onClick={handleAddExisting}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold disabled:opacity-40 cursor-pointer"
              >
                Thêm vào nhóm
              </button>
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <input
                type="text"
                value={newGroupName}
                onChange={e => setNewGroupName(e.target.value)}
                placeholder="Hoặc tạo nhanh nhóm mới (VD: Lenovo LOQ 15)..."
                className="matrix-input-cell flex-1 min-w-[200px] bg-white"
              />
              <button
                type="button"
                disabled={!newGroupName.trim() || creatingGroup}
                onClick={handleCreateQuickGroup}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-blue-600 text-blue-700 hover:bg-blue-50 text-xs font-semibold disabled:opacity-40 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                {creatingGroup ? 'Đang tạo...' : 'Tạo nhóm mới'}
              </button>
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-slate-700 block">
              Nhãn cấu hình hiển thị trên thẻ (tùy chọn)
            </label>
            <input
              type="text"
              value={state.customLabel}
              onChange={e => setState(prev => ({ ...prev, customLabel: e.target.value }))}
              placeholder={state.autoLabel ? `Mặc định tự động: ${state.autoLabel}` : 'Để trống để hệ thống tự lọc từ thông số'}
              className="matrix-input-cell w-full bg-white"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="text-xs">
              {statusMsg && (
                <span
                  className={`inline-flex items-center gap-1 font-semibold ${
                    statusMsg.kind === 'ok' ? 'text-emerald-700' : 'text-rose-600'
                  }`}
                >
                  {statusMsg.kind === 'ok' && <CheckCircle2 className="w-3.5 h-3.5" />}
                  {statusMsg.text}
                </span>
              )}
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Đang lưu...' : 'Lưu liên kết nhóm'}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
