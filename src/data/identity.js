/* Kimlik ve organizasyon seed verisi — sahibi: Anıl Serdar Ünal. All prices, statistics, people and responses are illustrative demo data. */
window.UKUS_DEMO = window.UKUS_DEMO || {};
Object.assign(window.UKUS_DEMO, {
  // Customer is either an organization or an individual, never both (complete, disjoint subtypes).
  customers: [
    { id: 'org-ukus', type: 'organization', name: 'UKUŞ Workspace', email: 'billing@example.com', budget: 100 },
    { id: 'ind-demo', type: 'individual', name: 'Demo Kullanıcı', email: 'user@example.com', budget: 20 }
  ],
  // Organization users and teams. Membership (OrgUserTeam) and team projects (TeamProject) are many-to-many.
  teams: [
    { id: 'team_platform', organization: 'org-ukus', name: 'Platform' },
    { id: 'team_research', organization: 'org-ukus', name: 'Araştırma' }
  ],
  members: [
    { id: 'user_1', organization: 'org-ukus', name: 'Demo Kullanıcı', email: 'user@example.com', role: 'Yönetici', teams: ['team_platform', 'team_research'] },
    { id: 'user_2', organization: 'org-ukus', name: 'Platform Üyesi', email: 'platform@example.com', role: 'Geliştirici', teams: ['team_platform'] },
    { id: 'user_3', organization: 'org-ukus', name: 'Araştırma Üyesi', email: 'research@example.com', role: 'Geliştirici', teams: ['team_research'] }
  ],
  // Every project belongs to exactly one customer. Individual projects have no team.
  projects: [
    { id: 'inference', name: 'inference-service', desc: 'Ana uygulama ve model deneyleri', color: 'green', customer: 'org-ukus', teams: ['team_platform'] },
    { id: 'research', name: 'research-lab', desc: 'Model değerlendirme çalışmaları', color: 'purple', customer: 'org-ukus', teams: ['team_research', 'team_platform'] },
    { id: 'personal', name: 'personal-sandbox', desc: 'Kişisel denemeler', color: 'orange', customer: 'ind-demo', teams: [] }
  ]
});
