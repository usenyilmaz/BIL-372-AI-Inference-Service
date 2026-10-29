/* API anahtarı ve MCP bağlantısı seed verisi — sahibi: Ural Şenyılmaz. All prices, statistics, people and responses are illustrative demo data. */
window.UKUS_DEMO = window.UKUS_DEMO || {};
Object.assign(window.UKUS_DEMO, {
  // Each key belongs to one project. Only the masked form is kept; a revoked key cannot start new requests.
  keys: [
    { id: 'key_demo_1', name: 'development-key', project: 'inference', masked: 'uk_demo_••••••••a9f2', createdAt: '2026-07-28T09:12:00.000Z', revokedAt: null },
    { id: 'key_demo_2', name: 'research-key', project: 'research', masked: 'uk_demo_••••••••b4c8', createdAt: '2026-07-30T13:40:00.000Z', revokedAt: null },
    { id: 'key_demo_3', name: 'sandbox-key', project: 'personal', masked: 'uk_demo_••••••••c71d', createdAt: '2026-07-31T18:05:00.000Z', revokedAt: null },
    { id: 'key_demo_4', name: 'old-ci-key', project: 'inference', masked: 'uk_demo_••••••••0e5b', createdAt: '2026-07-25T08:00:00.000Z', revokedAt: '2026-09-15T07:30:00.000Z' }
  ],
  connections: [
    { id: 'docs', name: 'Documentation', desc: 'Proje dokümantasyonunda ara', url: 'https://docs.example.com/mcp', icon: 'book', enabled: true, tools: 4, project: 'inference' },
    { id: 'files', name: 'Filesystem', desc: 'Çalışma alanındaki dosyaları keşfet', url: 'https://files.example.com/mcp', icon: 'folder', enabled: true, tools: 6, project: 'inference' },
    { id: 'research-docs', name: 'Research docs', desc: 'Araştırma notlarını keşfet', url: 'https://research.example.com/mcp', icon: 'book', enabled: true, tools: 3, project: 'research' }
  ]
});
