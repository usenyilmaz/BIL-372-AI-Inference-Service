/* Canlı API ile çalışma alanı (U3) — sahibi: Ural Şenyılmaz.
   Anıl'ın canlı hesap kabuğuna (src/accounts.js, U.accounts.views) ekran olarak eklenir. Kabuk yoksa (statik ön
   izleme, demo, testler) hiçbir şey yapmaz; demo çalışma alanı src/inference.js'dir.
   Akış: POST /api/inference → text/event-stream (start, delta, done | error). Durdurma isteği keser; sunucu
   kaydı "İptal edildi" olarak kapatır. Sohbet yalnızca bu sekmenin belleğinde tutulur (C4). */
(() => {
  const U = window.UKUS;
  if (!U || !U.accounts || !U.api) return;
  const { views, draw, back, safe, notice } = U.accounts;
  const api = U.api;

  let models = null, modelId = null, messages = [], controller = null, last = null, config = null;
  const newKey = () => (window.crypto && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9_-]/g, '');
  const app = () => document.querySelector('#app');
  const money = v => '$' + Number(v).toFixed(6);

  function bubble(m) {
    const who = m.role === 'user' ? 'Sen' : safe(m.model || 'Model');
    return `<article class="message" data-role="${m.role}"><div class="message-author">${who}${m.served ? `<small> · yanıtlayan: ${safe(m.served)}</small>` : ''}</div>`
      + `<div class="message-content">${safe(m.content)}${m.streaming ? '<span class="stream-cursor"></span>' : ''}</div>`
      + (m.stats ? `<div class="message-footer" data-stats><span>${m.stats.inputTokens} giriş</span><span>${m.stats.outputTokens} çıkış</span><span>${m.stats.cacheHitTokens} cache hit</span><span>${money(m.stats.cost)}</span></div>` : '')
      + (m.error ? `<p class="muted" data-error>${safe(m.error)}</p>` : '') + '</article>';
  }
  function conversation() {
    const box = app().querySelector('[data-conversation]');
    if (box) box.innerHTML = messages.map(bubble).join('');
  }

  async function open(user) {
    if (!config) config = await api('/api/inference/config').catch(() => ({ servedModel: null }));
    if (!models) {
      try { models = await api('/api/models'); }
      catch (error) { if (error.status !== 501) throw error; draw('Çalışma alanı', back + `<p class="muted">${safe(error.message)}</p>`); return; }
    }
    if (!models.some(m => String(m.id) === String(modelId))) modelId = models[0]?.id ?? null;
    const options = models.map(m => `<option value="${safe(m.id)}" ${String(m.id) === String(modelId) ? 'selected' : ''}>${safe(m.name)} · ${safe(m.providerName)}</option>`).join('');
    draw('Çalışma alanı', back
      + `<p class="tag" data-beta>Beta: katalogdaki bütün modeller ${config.servedModel ? `<strong>${safe(config.servedModel)}</strong> modeline` : 'tek bir yerel modele'} yönlendirilir. Ücret seçtiğin modelin fiyatıyla hesaplanır.</p>`
      + `<div data-conversation aria-live="polite">${messages.map(bubble).join('')}</div>`
      + `<form data-live="workspace" data-op="send"><label class="field">Model<select name="modelId" ${models.length ? '' : 'disabled'}>${options}</select></label>`
      + '<label class="field">Mesaj<textarea name="prompt" required maxlength="20000"></textarea></label>'
      + '<button class="btn primary">Gönder</button></form>'
      + '<p><button class="btn" type="button" data-workspace-stop hidden>Durdur</button> <button class="btn" type="button" data-workspace-clear>Yeni sohbet</button></p>'
      + `<details data-api-sample><summary>Uygulamandan çağır (OpenAI uyumlu)</summary><pre class="code-block">${safe(sample(models.find(m => String(m.id) === String(modelId))))}</pre>`
      + '<p class="muted small">API anahtarını API anahtarları ekranından oluştur; sunucu ortam değişkeninde tut, tarayıcı koduna ekleme.</p></details>');
    if (!models.length) notice('Yayında model yok.');
    app().querySelector('[data-workspace-stop]').addEventListener('click', () => controller && controller.abort());
    app().querySelector('[data-workspace-clear]').addEventListener('click', () => { if (!controller) { messages = []; conversation(); } });
  }

  function sample(model) {
    return `from openai import OpenAI
import os

client = OpenAI(api_key=os.environ["UKUS_API_KEY"], base_url="${location.origin}/v1")
response = client.chat.completions.create(
    model="${model ? model.name : 'Claude Sonnet'}",
    messages=[{"role": "user", "content": "Merhaba, UKUŞ!"}],
)
print(response.choices[0].message.content)

# curl ${location.origin}/v1/chat/completions -H "Authorization: Bearer $UKUS_API_KEY" \\
#   -H "Content-Type: application/json" -d '{"model": "${model ? model.name : 'Claude Sonnet'}", "messages": [{"role": "user", "content": "Merhaba"}]}'`;
  }

  /* Sunucu olaylarını (event: …\ndata: …\n\n) okur; her tam olay için onEvent(ad, veri) çağrılır. */
  async function readEvents(response, onEvent) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
      let at;
      while ((at = buffer.indexOf('\n\n')) >= 0) {
        const block = buffer.slice(0, at); buffer = buffer.slice(at + 2);
        const name = (/^event: (.*)$/m.exec(block) || [])[1];
        const data = (/^data: (.*)$/m.exec(block) || [])[1];
        if (name && data) onEvent(name, JSON.parse(data));
      }
      if (done) return;
    }
  }

  async function send(values) {
    if (controller) return;
    const prompt = String(values.prompt || '').trim();
    if (!prompt) return;
    modelId = values.modelId;
    const chosen = models.find(m => String(m.id) === String(modelId));
    const history = messages.filter(m => !m.error && m.content).map(m => ({ role: m.role, content: m.content }));
    const reply = { role: 'assistant', model: chosen?.name, content: '', streaming: true };
    messages.push({ role: 'user', content: prompt }, reply);
    conversation();
    const form = app().querySelector('form[data-live="workspace"]');
    if (form) form.elements.prompt.value = '';
    const stop = app().querySelector('[data-workspace-stop]');
    controller = new AbortController();
    if (stop) stop.hidden = false;
    try {
      const response = await fetch('/api/inference', {
        method: 'POST', credentials: 'same-origin', signal: controller.signal,
        headers: { 'X-UKUS-Request': '1', 'Content-Type': 'application/json' },
        body: JSON.stringify({ modelId: Number(modelId), messages: [...history, { role: 'user', content: prompt }], idempotencyKey: newKey() })
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw Object.assign(new Error(data.message || 'İstek tamamlanamadı.'), { status: response.status, code: data.code });
      }
      await readEvents(response, (name, data) => {
        if (name === 'start') reply.served = data.servedModel;
        else if (name === 'delta') reply.content += data.text;
        else if (name === 'done') { reply.stats = data; last = data; }
        else if (name === 'error') reply.error = data.message;
        conversation();
      });
    } catch (error) {
      if (error.name === 'AbortError') reply.error = 'Yanıt durduruldu. İstek "İptal edildi" olarak kaydedildi ve ücretlendirilmedi.';
      else { reply.error = error.message; if (error.status === 401) throw error; }
    } finally {
      reply.streaming = false;
      controller = null;
      if (stop) stop.hidden = true;
      conversation();
    }
  }

  views.push({
    id: 'workspace', label: 'Çalışma alanı',
    visible: user => ['individual', 'organization'].includes(user.kind) && !user.mustChangePassword,
    open,
    submit: values => send(values)
  });
  U.inferenceLive = { readEvents, lastResult: () => last };
})();
