// ============ 统一提醒系统：回味 / 想去防腐 / 心愿防腐 ============
const Reminders = (() => {
  const MUTED_KEY = 'mutedReminders';
  const sessionIgnored = new Set();

  async function getMuted() {
    return await DB.Meta.getValue(MUTED_KEY, []);
  }
  async function mute(key) {
    const muted = await getMuted();
    if (!muted.includes(key)) muted.push(key);
    await DB.Meta.setValue(MUTED_KEY, muted);
  }
  async function unmute(key) {
    const muted = await getMuted();
    await DB.Meta.setValue(MUTED_KEY, muted.filter((k) => k !== key));
  }

  // 回味提醒一次最多单独列这么多条，剩下的折成一张汇总卡，免得提醒栏被刷屏
  const MAX_REVISIT_SHOWN = 2;

  // 回味提醒按品牌合并：连锁店去过任意一家分店就算回味过了，
  // 一个牌子只提醒一次，不再把每家分店都列一遍。
  function computeRevisit(approved, muted) {
    const units = new Map(); // brand 或单店 id → 分店列表
    for (const r of approved) {
      const k = r.brand ? `brand:${r.brand}` : r.id;
      if (!units.has(k)) units.set(k, []);
      units.get(k).push(r);
    }

    const due = [];
    for (const [unitKey, branches] of units) {
      const key = `revisit:${unitKey}`;
      if (muted.includes(key)) continue;
      // 以前是按分店静音的（revisit:<id>），全部分店都静音过的牌子就别再冒出来了
      if (branches.every((b) => muted.includes(`revisit:${b.id}`))) continue;
      // 整个牌子里最近一次去（没去过就用加入日期）
      const refDate = branches.map((b) => b.lastVisitAt || b.addedAt).filter(Boolean).sort().pop();
      if (!refDate || Utils.daysSince(refDate) <= Settings.current.revisitDays) continue;
      const isBrand = unitKey.startsWith('brand:') && branches.length > 1;
      const r = branches[0];
      due.push({
        key, type: 'revisit', refDate,
        mustGo: branches.some((b) => b.myRating === '必回访'),
        text: `${isBrand ? r.brand : r.name} ${Utils.formatMonthsAgo(refDate)}没去了，回味一下？`,
        action: isBrand ? () => Archive.openBrandDetail(r.brand, branches) : () => Archive.openDetail(r.id),
      });
    }

    // 必回访优先，其次是最久没去的
    due.sort((a, b) => (b.mustGo - a.mustGo) || a.refDate.localeCompare(b.refDate));
    // 先排名再去掉本次忽略的：忽略一条不会把下一条顶上来，否则会越点越多
    const shown = due.slice(0, MAX_REVISIT_SHOWN).filter((it) => !sessionIgnored.has(it.key));
    const rest = due.length - MAX_REVISIT_SHOWN;
    if (rest > 0) {
      const key = 'revisitMore:agg';
      if (!muted.includes(key) && !sessionIgnored.has(key)) {
        shown.push({
          key, type: 'revisitMore',
          text: `还有 ${rest} 家也很久没去了，去档案里翻翻？`,
          action: () => App.switchView('archive'),
        });
      }
    }
    return shown;
  }

  async function computeAll() {
    const [restaurants, wishes, muted, lastBackupAt] = await Promise.all([
      DB.Restaurants.all(), DB.Wishes.all(), getMuted(), DB.Meta.getValue('lastBackupAt', null),
    ]);
    const items = [];

    // 备份提醒排在最前面：别的提醒最多是错过一次尝鲜，数据丢了是不可逆的。
    // 数据库还空着的时候不提醒，免得刚装上就被唠叨。
    const recordCount = restaurants.length + wishes.length;
    if (recordCount > 0) {
      const key = 'backup:agg';
      if (!muted.includes(key) && !sessionIgnored.has(key)) {
        const daysSinceBackup = lastBackupAt == null
          ? null
          : Math.floor((Date.now() - lastBackupAt) / (1000 * 60 * 60 * 24));
        if (daysSinceBackup == null || daysSinceBackup > Settings.current.backupDays) {
          items.push({
            key, type: 'backup',
            text: daysSinceBackup == null
              ? `${recordCount} 条记录只存在这台手机上，还没备份过，点这里导出`
              : `已经 ${daysSinceBackup} 天没备份了，点这里导出完整备份`,
            action: () => Settings.doExport(true),
          });
        }
      }
    }

    const approved = restaurants.filter((r) => r.status === 'approved');
    items.push(...computeRevisit(approved, muted));

    const shops = restaurants.filter((r) => r.status === 'wishlist');
    const decayedShops = shops.filter((s) => Utils.daysSince(s.addedAt) > Settings.current.shopDecayDays);
    if (decayedShops.length) {
      const key = 'shopDecay:agg';
      if (!muted.includes(key) && !sessionIgnored.has(key)) {
        items.push({
          key, type: 'shopDecay',
          text: `${decayedShops.length} 家想去超过 ${Settings.current.shopDecayDays} 天了，还想去吗？`,
          action: () => App.switchView('wantgo', 'shops'),
        });
      }
    }

    const openWishes = wishes.filter((w) => w.status === 'open');
    const decayedWishes = openWishes.filter((w) => Utils.daysSince(w.createdAt) > Settings.current.wishDecayDays);
    if (decayedWishes.length) {
      const key = 'wishDecay:agg';
      if (!muted.includes(key) && !sessionIgnored.has(key)) {
        items.push({
          key, type: 'wishDecay',
          text: `${decayedWishes.length} 个心愿超过 ${Settings.current.wishDecayDays} 天没动静了`,
          action: () => App.switchView('wantgo', 'wishes'),
        });
      }
    }

    const missingLocation = approved.filter((r) => !r.location);
    if (missingLocation.length) {
      const key = 'missingLocation:agg';
      if (!muted.includes(key) && !sessionIgnored.has(key)) {
        items.push({
          key, type: 'missingLocation',
          text: `${missingLocation.length} 家认可餐厅没填坐标，地图上看不到`,
          action: () => Archive.openMissingLocationList(),
        });
      }
    }

    return items;
  }

  async function render(container) {
    const items = await computeAll();
    container.innerHTML = '';
    for (const item of items) {
      const card = UI.el(`
        <div class="reminder-card">
          <span class="reminder-text">${Utils.escapeHTML(item.text)}</span>
          <div class="reminder-actions">
            <button data-act="ignore">忽略</button>
            <button data-act="mute">不再提醒</button>
          </div>
        </div>
      `);
      card.querySelector('.reminder-text').onclick = item.action;
      card.querySelector('[data-act="ignore"]').onclick = (e) => {
        e.stopPropagation();
        sessionIgnored.add(item.key);
        card.remove();
      };
      card.querySelector('[data-act="mute"]').onclick = async (e) => {
        e.stopPropagation();
        await mute(item.key);
        card.remove();
      };
      container.appendChild(card);
    }
  }

  async function describeKey(key) {
    const [type, id] = key.split(':');
    if (type === 'revisit' && id === 'brand') return `回味提醒 · ${key.slice('revisit:brand:'.length)}`;
    if (type === 'revisitMore') return '回味提醒 · 其余汇总';
    if (type === 'revisit') {
      const r = await DB.Restaurants.get(id);
      return r ? `回味提醒 · ${r.name}` : '回味提醒 · 已删除的餐厅';
    }
    if (type === 'backup') return '备份提醒';
    if (type === 'shopDecay') return '想去防腐提醒';
    if (type === 'wishDecay') return '心愿防腐提醒';
    if (type === 'missingLocation') return '缺坐标提醒';
    return key;
  }

  return { computeAll, render, getMuted, mute, unmute, describeKey };
})();
