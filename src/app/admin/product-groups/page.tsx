'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Layers,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Edit3,
  Check,
  X,
  ArrowUp,
  ArrowDown,
  Save,
  ExternalLink,
} from 'lucide-react';

interface GroupSummary {
  id: string;
  name: string;
  slug: string;
  brandId: string | null;
  brandName: string | null;
  description: string | null;
  sortOrder: number;
  memberCount: number;
  sampleLabels: string[];
}

interface GroupMember {
  productId: string;
  name: string;
  slug: string;
  model: string | null;
  series: string | null;
  condition: string;
  price: number;
  stock: number;
  status: string;
  customLabel: string | null;
  autoLabel: string;
  sortOrder: number;
}

interface GroupDetail extends GroupSummary {
  members: GroupMember[];
}

interface ProductCandidate {
  id: string;
  name: string;
  slug: string;
  model: string | null;
  series: string | null;
  suggestedSeries: string;
  brand: string | null;
  brandId: string | null;
  condition: string;
  price: number;
  stock: number;
  autoLabel: string;
  groupCount: number;
}

interface SuggestionGroup {
  name: string;
  slug: string;
  brandId: string | null;
  alreadyExists: boolean;
  products: Array<{
    id: string;
    name: string;
    condition: string;
    price: number;
    autoLabel: string;
  }>;
}

const fmtVnd = (n: number) => `${n.toLocaleString('vi-VN')}₫`;

export default function AdminProductGroupsPage() {
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [brands, setBrands] = useState<Array<{ id: string; name: string }>>([]);
  const [stats, setStats] = useState({
    totalProducts: 0,
    groupedProducts: 0,
    ungroupedProducts: 0,
    missingSeries: 0,
  });
  const [searchQ, setSearchQ] = useState('');
  const [brandFilter, setBrandFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Editor modal / drawer state
  const [editingGroup, setEditingGroup] = useState<GroupDetail | null>(null);
  const [isNewModal, setIsNewModal] = useState(false);
  const [formName, setFormName] = useState('');
  const [formBrandId, setFormBrandId] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formMembers, setFormMembers] = useState<GroupMember[]>([]);
  const [savingGroup, setSavingGroup] = useState(false);

  // Product picker inside editor
  const [prodQuery, setProdQuery] = useState('');
  const [prodCandidates, setProdCandidates] = useState<ProductCandidate[]>([]);
  const [searchingProds, setSearchingProds] = useState(false);

  // Auto-suggest modal
  const [showSuggestModal, setShowSuggestModal] = useState(false);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [suggestions, setSuggestions] = useState<SuggestionGroup[]>([]);
  const [selectedSuggestionSlugs, setSelectedSuggestionSlugs] = useState<Set<string>>(new Set());
  const [applyingSuggestions, setApplyingSuggestions] = useState(false);

  const loadGroups = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (searchQ.trim()) params.set('q', searchQ.trim());
      if (brandFilter) params.set('brandId', brandFilter);
      const res = await fetch(`/api/admin/product-groups?${params.toString()}`, {
        credentials: 'same-origin',
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || 'Không tải được danh sách nhóm.');
      setGroups(json.data.items || []);
      setStats(json.data.stats || { totalProducts: 0, groupedProducts: 0, ungroupedProducts: 0, missingSeries: 0 });
      setBrands(json.data.brands || []);
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Lỗi tải dữ liệu.' });
    } finally {
      setLoading(false);
    }
  }, [searchQ, brandFilter]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadGroups();
    }, 180);
    return () => clearTimeout(timer);
  }, [loadGroups]);

  // Product search inside group editor
  useEffect(() => {
    if (!editingGroup && !isNewModal) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setSearchingProds(true);
      const params = new URLSearchParams({ mode: 'products', limit: '40' });
      if (prodQuery.trim()) params.set('q', prodQuery.trim());
      if (formBrandId) params.set('brandId', formBrandId);
      fetch(`/api/admin/product-groups?${params.toString()}`, {
        credentials: 'same-origin',
        signal: controller.signal,
      })
        .then(r => r.json())
        .then(json => {
          if (json?.success) setProdCandidates(json.data || []);
        })
        .catch(() => {})
        .finally(() => {
          if (!controller.signal.aborted) setSearchingProds(false);
        });
    }, 220);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [editingGroup, isNewModal, prodQuery, formBrandId]);

  const openNewGroup = () => {
    setEditingGroup(null);
    setIsNewModal(true);
    setFormName('');
    setFormBrandId('');
    setFormDescription('');
    setFormMembers([]);
    setProdQuery('');
    setNotice(null);
  };

  const openEditGroup = async (id: string) => {
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/product-groups/${encodeURIComponent(id)}`, {
        credentials: 'same-origin',
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || 'Không tải được chi tiết nhóm.');
      const detail: GroupDetail = json.data;
      setIsNewModal(false);
      setEditingGroup(detail);
      setFormName(detail.name);
      setFormBrandId(detail.brandId || '');
      setFormDescription(detail.description || '');
      setFormMembers(detail.members || []);
      setProdQuery('');
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Lỗi mở nhóm.' });
    }
  };

  const closeEditor = () => {
    setEditingGroup(null);
    setIsNewModal(false);
  };

  const addMemberFromCandidate = (c: ProductCandidate) => {
    if (formMembers.some(m => m.productId === c.id)) return;
    setFormMembers(prev => [
      ...prev,
      {
        productId: c.id,
        name: c.name,
        slug: c.slug,
        model: c.model,
        series: c.series,
        condition: c.condition,
        price: c.price,
        stock: c.stock,
        status: 'ACTIVE',
        customLabel: null,
        autoLabel: c.autoLabel,
        sortOrder: prev.length,
      },
    ]);
  };

  const removeMember = (productId: string) => {
    setFormMembers(prev => prev.filter(m => m.productId !== productId));
  };

  const moveMember = (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= formMembers.length) return;
    setFormMembers(prev => {
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, item);
      return copy;
    });
  };

  const handleSaveGroup = async () => {
    if (!formName.trim()) {
      setNotice({ kind: 'err', text: 'Vui lòng nhập tên nhóm cấu hình.' });
      return;
    }
    setSavingGroup(true);
    setNotice(null);
    try {
      const payload = {
        name: formName.trim(),
        brandId: formBrandId || null,
        description: formDescription.trim() || null,
        members: formMembers.map((m, idx) => ({
          productId: m.productId,
          customLabel: m.customLabel?.trim() || null,
          sortOrder: idx,
        })),
      };
      const url = editingGroup
        ? `/api/admin/product-groups/${encodeURIComponent(editingGroup.id)}`
        : '/api/admin/product-groups';
      const method = editingGroup ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || 'Không lưu được nhóm.');
      setNotice({ kind: 'ok', text: editingGroup ? 'Đã cập nhật nhóm cấu hình.' : 'Đã tạo nhóm cấu hình mới.' });
      closeEditor();
      loadGroups();
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Lỗi lưu nhóm.' });
    } finally {
      setSavingGroup(false);
    }
  };

  const handleDeleteGroup = async (g: GroupSummary) => {
    if (!window.confirm(`Xóa nhóm "${g.name}" (${g.memberCount} sản phẩm)? Sản phẩm bên trong sẽ không bị xóa.`)) {
      return;
    }
    try {
      const res = await fetch(`/api/admin/product-groups/${encodeURIComponent(g.id)}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || 'Không xóa được nhóm.');
      setNotice({ kind: 'ok', text: `Đã xóa nhóm "${g.name}".` });
      loadGroups();
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Lỗi xóa nhóm.' });
    }
  };

  const openSuggestions = async () => {
    setShowSuggestModal(true);
    setLoadingSuggestions(true);
    try {
      const res = await fetch('/api/admin/product-groups?mode=suggestions', {
        credentials: 'same-origin',
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || 'Không tải được gợi ý.');
      const list: SuggestionGroup[] = json.data.suggestions || [];
      setSuggestions(list);
      setSelectedSuggestionSlugs(new Set(list.filter(s => !s.alreadyExists).map(s => s.slug)));
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Lỗi tải gợi ý.' });
      setShowSuggestModal(false);
    } finally {
      setLoadingSuggestions(false);
    }
  };

  const handleApplySuggestions = async () => {
    const chosen = suggestions.filter(s => selectedSuggestionSlugs.has(s.slug));
    if (chosen.length === 0) return;
    setApplyingSuggestions(true);
    try {
      const res = await fetch('/api/admin/product-groups', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'apply-suggestions',
          updateSeries: true,
          groups: chosen.map(g => ({
            name: g.name,
            brandId: g.brandId,
            productIds: g.products.map(p => p.id),
          })),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || 'Không áp dụng được gợi ý.');
      setShowSuggestModal(false);
      setNotice({
        kind: 'ok',
        text: `Đã tạo ${json.data.createdGroups} nhóm mới và liên kết ${json.data.linkedMembers} lượt sản phẩm (đồng thời chuẩn hóa Series).`,
      });
      loadGroups();
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Lỗi áp dụng gợi ý.' });
    } finally {
      setApplyingSuggestions(false);
    }
  };

  return (
    <div className="p-6 max-w-[1440px] mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-black text-slate-900 flex items-center gap-2">
            <Layers className="w-5 h-5 text-blue-600" />
            Nhóm Cấu Hình Sản Phẩm &amp; Chuẩn Hóa Dòng Máy
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Liên kết các sản phẩm cùng dòng (nhiều cấu hình khác nhau) để khách chuyển nhanh trên trang chi tiết. 1 sản phẩm có thể thuộc nhiều nhóm.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={openSuggestions}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-emerald-600 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 text-xs font-bold transition cursor-pointer"
          >
            <Sparkles className="w-4 h-4" />
            Gợi ý gom nhóm tự động
          </button>
          <button
            type="button"
            onClick={openNewGroup}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Tạo nhóm cấu hình
          </button>
        </div>
      </div>

      {/* Notice */}
      {notice && (
        <div
          className={`flex items-center justify-between px-4 py-2.5 rounded-xl border text-xs font-semibold ${
            notice.kind === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Tổng sản phẩm đang bán</div>
          <div className="text-2xl font-black text-slate-900 mt-1 tabular-nums">{stats.totalProducts}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Đã gắn nhóm cấu hình</div>
          <div className="text-2xl font-black text-emerald-600 mt-1 tabular-nums">
            {stats.groupedProducts}
            <span className="text-xs font-semibold text-slate-400 ml-1.5">
              ({stats.totalProducts > 0 ? Math.round((stats.groupedProducts / stats.totalProducts) * 100) : 0}%)
            </span>
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Chưa gắn nhóm</div>
          <div className="text-2xl font-black text-amber-600 mt-1 tabular-nums">{stats.ungroupedProducts}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Tổng số nhóm cấu hình</div>
          <div className="text-2xl font-black text-blue-600 mt-1 tabular-nums">{groups.length}</div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex items-center gap-3 bg-white border border-slate-200 rounded-xl p-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQ}
            onChange={e => setSearchQ(e.target.value)}
            placeholder="Tìm theo tên nhóm hoặc slug (VD: LOQ, Legion, TUF)..."
            className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-200 focus:outline-none focus:border-blue-500"
          />
        </div>
        <select
          value={brandFilter}
          onChange={e => setBrandFilter(e.target.value)}
          className="px-3 py-2 text-xs rounded-lg border border-slate-200 bg-white"
        >
          <option value="">Tất cả thương hiệu</option>
          {brands.map(b => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
      </div>

      {/* Groups Table */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xs">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
            <tr>
              <th className="px-4 py-3 font-bold">Tên Nhóm Cấu Hình</th>
              <th className="px-4 py-3 font-bold">Thương hiệu</th>
              <th className="px-4 py-3 font-bold text-center">Số SP</th>
              <th className="px-4 py-3 font-bold">Cấu hình tiêu biểu</th>
              <th className="px-4 py-3 font-bold text-right">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-slate-400">
                  Đang tải danh sách nhóm cấu hình...
                </td>
              </tr>
            ) : groups.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-slate-500">
                  Chưa có nhóm cấu hình nào. Bấm <strong>Gợi ý gom nhóm tự động</strong> để hệ thống quét toàn bộ sản phẩm và tạo nhanh!
                </td>
              </tr>
            ) : (
              groups.map(g => (
                <tr key={g.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3">
                    <div className="font-bold text-slate-900">{g.name}</div>
                    <div className="text-[11px] font-mono text-slate-400">{g.slug}</div>
                  </td>
                  <td className="px-4 py-3 text-slate-700">{g.brandName || '—'}</td>
                  <td className="px-4 py-3 text-center">
                    <span className="inline-flex items-center justify-center min-w-[28px] px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 font-bold tabular-nums">
                      {g.memberCount}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {g.sampleLabels.map((lbl, idx) => (
                        <span
                          key={idx}
                          className="inline-block max-w-[260px] truncate rounded bg-slate-100 px-2 py-0.5 text-[11px] text-slate-700"
                          title={lbl}
                        >
                          {lbl}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                    <button
                      type="button"
                      onClick={() => openEditGroup(g.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:border-blue-400 hover:text-blue-700 font-semibold cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" /> Quản lý SP
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteGroup(g)}
                      className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-200 hover:border-rose-300 hover:text-rose-600 cursor-pointer"
                      title="Xóa nhóm"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* ================================================================= */}
      {/* MODAL: CREATE / EDIT GROUP & MEMBERS                              */}
      {/* ================================================================= */}
      {(editingGroup || isNewModal) && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200">
              <h2 className="text-base font-black text-slate-900">
                {editingGroup ? `Chỉnh sửa nhóm: ${editingGroup.name}` : 'Tạo nhóm cấu hình mới'}
              </h2>
              <button type="button" onClick={closeEditor} className="p-1 rounded-lg hover:bg-slate-100 cursor-pointer">
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto flex-1 space-y-5">
              {/* Group metadata */}
              <div className="grid grid-cols-3 gap-3 text-xs">
                <div className="space-y-1">
                  <label className="font-bold text-slate-700 block">Tên nhóm cấu hình *</label>
                  <input
                    type="text"
                    value={formName}
                    onChange={e => setFormName(e.target.value)}
                    placeholder="VD: Lenovo LOQ 15IRH11E"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-bold text-slate-700 block">Thương hiệu</label>
                  <select
                    value={formBrandId}
                    onChange={e => setFormBrandId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                  >
                    <option value="">-- Không chọn --</option>
                    {brands.map(b => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="font-bold text-slate-700 block">Ghi chú nội bộ</label>
                  <input
                    type="text"
                    value={formDescription}
                    onChange={e => setFormDescription(e.target.value)}
                    placeholder="VD: Dòng LOQ 2025 vỏ xám..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>
              </div>

              {/* Two-column member manager */}
              <div className="grid grid-cols-12 gap-4">
                {/* Left: Product search & add */}
                <div className="col-span-5 border border-slate-200 rounded-xl p-3 flex flex-col max-h-[420px]">
                  <div className="text-xs font-bold text-slate-800 mb-2">Thêm sản phẩm vào nhóm</div>
                  <div className="relative mb-2">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={prodQuery}
                      onChange={e => setProdQuery(e.target.value)}
                      placeholder="Tìm tên SP, mã hãng, series..."
                      className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded-lg border border-slate-200"
                    />
                  </div>
                  <div className="overflow-y-auto flex-1 divide-y divide-slate-100 text-xs">
                    {searchingProds ? (
                      <div className="py-6 text-center text-slate-400">Đang tìm...</div>
                    ) : prodCandidates.length === 0 ? (
                      <div className="py-6 text-center text-slate-400">Không tìm thấy sản phẩm phù hợp.</div>
                    ) : (
                      prodCandidates.map(c => {
                        const added = formMembers.some(m => m.productId === c.id);
                        return (
                          <div key={c.id} className="py-2 flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-800 line-clamp-2">{c.name}</div>
                              <div className="text-[11px] text-slate-500 mt-0.5">
                                {fmtVnd(c.price)} · <span className="font-mono">{c.condition}</span>
                                {c.groupCount > 0 && ` · Đang ở ${c.groupCount} nhóm`}
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={added}
                              onClick={() => addMemberFromCandidate(c)}
                              className={`shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                                added
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 cursor-default'
                                  : 'bg-blue-600 text-white hover:bg-blue-700'
                              }`}
                            >
                              {added ? 'Đã thêm' : '+ Thêm'}
                            </button>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* Right: Assigned members with custom label & ordering */}
                <div className="col-span-7 border border-slate-200 rounded-xl p-3 flex flex-col max-h-[420px]">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold text-slate-800">
                      Sản phẩm trong nhóm ({formMembers.length})
                    </span>
                    <span className="text-[11px] text-slate-500">
                      Bỏ trống nhãn tùy chỉnh để tự động trích xuất cấu hình
                    </span>
                  </div>
                  <div className="overflow-y-auto flex-1 space-y-2 text-xs">
                    {formMembers.length === 0 ? (
                      <div className="py-10 text-center text-slate-400">
                        Chưa có sản phẩm nào trong nhóm này. Chọn sản phẩm ở cột bên trái để thêm.
                      </div>
                    ) : (
                      formMembers.map((m, idx) => (
                        <div
                          key={m.productId}
                          className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 space-y-1.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="font-bold text-slate-900 line-clamp-1">{m.name}</div>
                              <div className="flex items-center gap-2 text-[11px] text-slate-500 mt-0.5">
                                <span className="font-bold text-rose-600">{fmtVnd(m.price)}</span>
                                <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 font-semibold">
                                  {m.condition}
                                </span>
                                <Link
                                  href={`/laptop/${m.slug}`}
                                  target="_blank"
                                  className="inline-flex items-center gap-0.5 text-blue-600 hover:underline"
                                >
                                  Xem trang <ExternalLink className="w-3 h-3" />
                                </Link>
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => moveMember(idx, -1)}
                                className="p-1 rounded hover:bg-slate-200 disabled:opacity-30 cursor-pointer"
                                title="Đưa lên"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === formMembers.length - 1}
                                onClick={() => moveMember(idx, 1)}
                                className="p-1 rounded hover:bg-slate-200 disabled:opacity-30 cursor-pointer"
                                title="Đưa xuống"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => removeMember(m.productId)}
                                className="p-1 rounded text-rose-600 hover:bg-rose-50 cursor-pointer"
                                title="Gỡ khỏi nhóm"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                          <input
                            type="text"
                            value={m.customLabel || ''}
                            onChange={e =>
                              setFormMembers(prev =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, customLabel: e.target.value } : item
                                )
                              )
                            }
                            placeholder={`Tự động: ${m.autoLabel}`}
                            className="w-full px-2.5 py-1 text-[11px] rounded border border-slate-200 bg-white"
                          />
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-slate-200 bg-slate-50">
              <button
                type="button"
                onClick={closeEditor}
                className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-white cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={savingGroup}
                onClick={handleSaveGroup}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                <Save className="w-4 h-4" />
                {savingGroup ? 'Đang lưu...' : 'Lưu nhóm cấu hình'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL: AUTO-SUGGEST GROUPS FROM EXISTING PRODUCTS                 */}
      {/* ================================================================= */}
      {showSuggestModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200">
              <div>
                <h2 className="text-base font-black text-slate-900 flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-emerald-600" />
                  Gợi ý gom nhóm tự động &amp; Chuẩn hóa Series
                </h2>
                <p className="text-xs text-slate-500">
                  Hệ thống tự phân tích tên sản phẩm để tìm các cấu hình cùng dòng (≥ 2 sản phẩm). Tick chọn các nhóm bạn muốn áp dụng.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowSuggestModal(false)}
                className="p-1 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto flex-1 space-y-2.5">
              {loadingSuggestions ? (
                <div className="py-12 text-center text-xs text-slate-500">
                  Đang phân tích toàn bộ danh mục sản phẩm...
                </div>
              ) : suggestions.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500">
                  Không có thêm gợi ý nhóm nào.
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between text-xs pb-2 border-b border-slate-100">
                    <span className="font-semibold text-slate-700">
                      Tìm thấy {suggestions.length} nhóm đề xuất · Đã chọn {selectedSuggestionSlugs.size} nhóm
                    </span>
                    <div className="space-x-2">
                      <button
                        type="button"
                        onClick={() => setSelectedSuggestionSlugs(new Set(suggestions.map(s => s.slug)))}
                        className="text-blue-600 font-semibold hover:underline cursor-pointer"
                      >
                        Chọn tất cả
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedSuggestionSlugs(new Set())}
                        className="text-slate-500 font-semibold hover:underline cursor-pointer"
                      >
                        Bỏ chọn
                      </button>
                    </div>
                  </div>
                  {suggestions.map(s => {
                    const checked = selectedSuggestionSlugs.has(s.slug);
                    return (
                      <label
                        key={s.slug}
                        className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition ${
                          checked ? 'border-emerald-500 bg-emerald-50/40' : 'border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            setSelectedSuggestionSlugs(prev => {
                              const next = new Set(prev);
                              if (next.has(s.slug)) next.delete(s.slug);
                              else next.add(s.slug);
                              return next;
                            });
                          }}
                          className="mt-1 accent-emerald-600"
                        />
                        <div className="min-w-0 flex-1 text-xs">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-slate-900">{s.name}</span>
                            <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 font-bold text-[11px]">
                              {s.products.length} SP
                            </span>
                            {s.alreadyExists && (
                              <span className="px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 font-semibold text-[10px]">
                                Đã có nhóm (sẽ bổ sung SP thiếu)
                              </span>
                            )}
                          </div>
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {s.products.slice(0, 6).map(p => (
                              <span
                                key={p.id}
                                className="inline-flex items-center gap-1 rounded bg-white border border-slate-200 px-2 py-0.5 text-[11px] text-slate-700"
                              >
                                <span className="font-semibold text-slate-500">[{p.condition}]</span>
                                <span className="truncate max-w-[220px]">{p.autoLabel}</span>
                                <span className="font-bold text-rose-600">{fmtVnd(p.price)}</span>
                              </span>
                            ))}
                            {s.products.length > 6 && (
                              <span className="text-[11px] text-slate-500 self-center">
                                +{s.products.length - 6} SP khác
                              </span>
                            )}
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-slate-200 bg-slate-50">
              <button
                type="button"
                onClick={() => setShowSuggestModal(false)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-white cursor-pointer"
              >
                Đóng
              </button>
              <button
                type="button"
                disabled={applyingSuggestions || selectedSuggestionSlugs.size === 0}
                onClick={handleApplySuggestions}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                <Check className="w-4 h-4" />
                {applyingSuggestions
                  ? 'Đang áp dụng...'
                  : `Áp dụng ${selectedSuggestionSlugs.size} nhóm đã chọn`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
