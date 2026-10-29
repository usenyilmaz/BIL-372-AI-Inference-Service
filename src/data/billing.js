/* Abonelik ve indirim seed verisi — sahibi: Yavuz Selim Oktar. All prices, statistics, people and responses are illustrative demo data. */
window.UKUS_DEMO = window.UKUS_DEMO || {};
Object.assign(window.UKUS_DEMO, {
  // At most one active subscription (endedAt null) per customer; a plan change ends it and starts a new one.
  subscriptions: [
    { id: 'sub_org_1', customer: 'org-ukus', plan: 'Developer', startedAt: '2026-06-30T21:00:00.000Z', endedAt: '2026-08-31T21:00:00.000Z' },
    { id: 'sub_org_2', customer: 'org-ukus', plan: 'Team', startedAt: '2026-08-31T21:00:00.000Z', endedAt: null },
    { id: 'sub_ind_1', customer: 'ind-demo', plan: 'Developer', startedAt: '2026-07-31T21:00:00.000Z', endedAt: null }
  ],
  // Discount rates are percentages (0–100]; validTo is exclusive and optional.
  discounts: [
    { id: 'disc_student', name: 'Öğrenci indirimi', rate: 10, validFrom: '2026-06-30T21:00:00.000Z', validTo: null },
    { id: 'disc_launch', name: 'Lansman indirimi', rate: 5, validFrom: '2026-06-30T21:00:00.000Z', validTo: '2026-09-30T21:00:00.000Z' },
    { id: 'disc_academic', name: 'Akademik ortaklık', rate: 15, validFrom: '2026-06-30T21:00:00.000Z', validTo: null },
    { id: 'disc_volume', name: 'Hacim indirimi', rate: 80, validFrom: '2026-06-30T21:00:00.000Z', validTo: null }
  ],
  subscriptionDiscounts: [
    { subscription: 'sub_org_1', discount: 'disc_launch' },
    { subscription: 'sub_org_2', discount: 'disc_student' },
    { subscription: 'sub_org_2', discount: 'disc_launch' },
    { subscription: 'sub_ind_1', discount: 'disc_student' }
  ]
});
