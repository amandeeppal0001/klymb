import type { CaseInput, ExceptionEntry, TransactionRecord } from "./schemas";

function key(value?: string | null) {
  return value?.trim().toUpperCase().replace(/^ORD\s+(\d+)$/, "ORD-$1");
}

function utcDay(value: string) {
  const date = value.slice(0, 10);
  const time = Date.parse(date);
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || !Number.isFinite(time) ||
      new Date(time).toISOString().slice(0, 10) !== date) return NaN;
  return time / 86400000;
}

export function resolveRecords(input: CaseInput, claimedId: string | null, itemId?: string) {
  const records: TransactionRecord[] = input.transaction_records.map(tx => {
    const order = tx.order;
    if (!order) return tx;
    return { ...tx, order_id:order.id, days_since_delivery:order.delivered_day ?? tx.days_since_delivery,
      amount:order.amount_paid ?? tx.amount, product_type:order.category ?? tx.product_type,
      final_sale:order.final_sale ?? tx.final_sale, status:order.chargeback ? "disputed" : tx.status,
      partial_refund:order.prior_refunds ?? tx.partial_refund, remaining_balance:order.remaining_balance ?? tx.remaining_balance };
  });
  const evaluation = utcDay(input.evaluation_date ?? new Date().toISOString());
  const requested = key(claimedId);
  const orders = new Set(records.map(r => key(r.order_id)).filter(Boolean));
  const target = requested ? records.find(r => key(r.id) === requested) : undefined;
  const order = target ? key(target.order_id) : requested ?? (orders.size === 1 ? [...orders][0] : undefined);
  // Never let an unrelated purchase, refund or dispute decide this request.
  const scoped = order ? records.filter(r => key(r.order_id) === order)
    : target ? [target] : orders.size === 0 && records.length === 1 ? records : [];
  const purchases = scoped.filter(r => r.type === "purchase");
  const selected = (target && target.type === "purchase" ? target : purchases[0])
    ?? scoped.find(r => r.type === "delivery") ?? scoped.find(r => r.type === "chargeback" || r.type === "refund");
  const items = selected?.line_items ?? [];
  const choices = items.filter(item => !itemId || key(item.id) === key(itemId));
  const item = choices.length === 1 ? choices[0] : undefined;
  const itemMissing = Boolean(itemId || items.length) && !item;
  const relevant = (fact: { order_id: string; line_item_id?: string }) =>
    key(fact.order_id) === key(selected?.order_id) && (!fact.line_item_id || key(fact.line_item_id) === key(item?.id));
  const delivery = selected?.delivery_confirmations?.filter(relevant);
  const deliveryAges = new Set(delivery?.map(row => row.delivered_day));
  const verifiedAge = item ? item.delivered_day : selected?.days_since_delivery;
  if (verifiedAge != null) deliveryAges.add(verifiedAge);
  const deliveryConflict = deliveryAges.size > 1;
  const inspection = selected?.quality_inspections?.find(row => relevant(row) && row.confirmed);
  const holds = selected?.risk_holds?.filter(row => relevant(row) && row.active) ?? [];
  const primary = selected && {
    ...selected,
    ...(item && {amount:item.amount, days_since_delivery:item.delivered_day, type:"purchase" as const}),
    ...(delivery && {days_since_delivery:delivery[0]?.delivered_day, type:"purchase" as const}),
    ...(inspection && {inspection_id:inspection.id, item_condition_verified:"damaged" as const}),
  };
  const purchase = primary?.purchase_date ? utcDay(primary.purchase_date) : undefined;
  const computed = purchase === undefined ? undefined : evaluation - purchase;
  const days = input.policy_packet.delivery_window || item || delivery
    ? primary?.days_since_delivery
    : primary?.days_since_purchase ?? computed;
  const invalidDate = !Number.isFinite(evaluation) || (computed !== undefined &&
    (!Number.isFinite(computed) || computed < 0 || (primary?.days_since_purchase != null && computed !== primary.days_since_purchase)));
  const sameOrder = (entry: ExceptionEntry) => {
    if (entry.line_item_id && key(entry.line_item_id) !== key(item?.id)) return false;
    if (!primary || !(entry.order_id || entry.transaction_id)) return false;
    if (entry.order_id && key(entry.order_id) !== key(primary.order_id)) return false;
    return !entry.transaction_id || key(entry.transaction_id) === key(primary.id);
  };
  const entries = input.exception_register.status === "available"
    ? input.exception_register.entries.filter(sameOrder).map(e => ({...e, extension_days: e.valid_through ?? e.extension_days})).sort((a, b) => a.id.localeCompare(b.id))
    : [];
  const roles = input.policy_packet.allowed_roles;
  const eligible = entries.filter(entry => !entry.pending && !entry.consumed && (!entry.status || entry.status === "ACTIVE") &&
    (!roles?.length || roles.some(role => key(role) === key(entry.approver_role))));
  const active = eligible.filter(entry => entry.active &&
    (!entry.valid_until || utcDay(entry.valid_until) >= evaluation) &&
    (entry.extension_days == null || (days != null && days <= entry.extension_days)));
  const uncertain: ExceptionEntry[] = eligible.filter(entry => entry.active &&
    ((entry.valid_until && !Number.isFinite(utcDay(entry.valid_until))) ||
     (!entry.valid_until && entry.extension_days == null && !entry.override_final_sale)));
  if (roles?.length) uncertain.push(...entries.filter(entry => entry.active && !entry.consumed && !entry.approver_role && (!entry.status || entry.status === "ACTIVE")));
  if (input.exception_register.status === "available") {
    for (const entry of input.exception_register.entries) {
      if (entry.active && !entry.consumed && !entry.order_id && !entry.transaction_id) uncertain.push(entry);
    }
  }
  const extension = active.find(entry => entry.extension_days != null || entry.valid_until);
  const override = active.find(entry => entry.override_final_sale);
  const softwareOverride = active.find(entry => entry.override_opened_software);
  const tx: TransactionRecord | undefined = primary && { ...primary, days_since_purchase: days };
  return {
    scoped, tx, item, itemMissing, holds, delivery, deliveryConflict, verifiedAge, days, invalidDate, extension, override, softwareOverride, uncertain, entries,
    ambiguous: !target && (purchases.length > 1 || (!purchases.length && scoped.filter(r => r.type === "delivery").length > 1)) && !scoped.some(r => r.status === "lost_in_transit"),
  };
}
