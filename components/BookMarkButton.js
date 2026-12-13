'use client';
import { useState } from 'react';
import { supabase } from '../lib/supabase';

export default function BookmarkButton({ bookId, page = null, passageId = null, defaultLabel = '' }) {
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState(defaultLabel);
  const [group, setGroup] = useState('');
  const [groups, setGroups] = useState([]);
  const [state, setState] = useState('');

  async function show() {
    setOpen(true); setState('');
    const { data } = await supabase.from('bookmarks').select('group_name');
    setGroups([...new Set((data || []).map((r) => r.group_name).filter(Boolean))]);
  }

  async function save() {
    const { error } = await supabase.from('bookmarks').insert({
      book_id: bookId,
      page,
      passage_id: passageId ? String(passageId) : null,
      label: label.trim() || null,
      group_name: group.trim() || null,
    });
    if (error) return setState(error.message.includes('JWT') ? 'Войдите в аккаунт.' : error.message);
    setState('Сохранено ✓');
    setTimeout(() => { setOpen(false); setState(''); }, 800);
  }

  return (
    <span className="bm-wrap">
      <button type="button" className="ghost" onClick={show}>🔖 Закладка</button>
      {open && (
        <div className="bm-pop">
          <input placeholder="Название (необязательно)" value={label} onChange={(e) => setLabel(e.target.value)} />
          <input list="bm-groups" placeholder="Группа, например «Намаз»" value={group} onChange={(e) => setGroup(e.target.value)} />
          <datalist id="bm-groups">{groups.map((g) => <option key={g} value={g} />)}</datalist>
          <div className="row">
            <button type="button" onClick={save}>Сохранить</button>
            <button type="button" className="ghost" onClick={() => setOpen(false)}>Отмена</button>
          </div>
          {state && <div className="muted">{state}</div>}
        </div>
      )}
    </span>
  );
}