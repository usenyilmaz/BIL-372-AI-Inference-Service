const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { JSDOM } = require('jsdom');
const tick = () => new Promise(done => setImmediate(done));

test('live bootstrap, registration, session navigation, pending query and logout', async t => {
  const root = resolve(__dirname,'..');
  const dom = new JSDOM(readFileSync(resolve(root,'index.html'),'utf8'), {
    url:'http://localhost:8000/',runScripts:'outside-only'
  });
  t.after(()=>dom.window.close());
  const w=dom.window, d=w.document;
  const replies=[
    [401,{}],[201,{apiKey:'uk_test_opaque'}],
    [200,{kind:'individual',id:'12',customerId:'12',name:'Ada',email:'a@example.test'}],
    [200,[{id:'5',name:'ada-sandbox',requests:3,cost:'0.42000000'}]],[204,{}]
  ];
  const calls=[];
  w.fetch=async(path,options)=>{
    calls.push([path,options]);
    const [status,body]=replies.shift();
    return {status,ok:status>=200&&status<300,json:async()=>body};
  };
  for (const script of d.querySelectorAll('script[src]'))
    w.eval(readFileSync(resolve(root,script.getAttribute('src')),'utf8'));
  await tick();
  assert.equal(d.querySelector('h1').textContent,'Giriş yap');
  w.dispatchEvent(new w.HashChangeEvent('hashchange'));
  assert.equal(d.querySelector('h1').textContent,'Giriş yap');
  function click(selector){d.querySelector(selector).click();}
  function submit(values) {
    const f=d.querySelector('form');
    for(const [k,v] of Object.entries(values)) f.elements[k].value=v;
    f.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
  }
  click('[data-live-click="signup"]');
  submit({email:'a@example.test',fullName:'Ada',password:'secret-test'});
  await tick();
  assert.equal(d.querySelector('code').textContent,'uk_test_opaque');
  click('[data-live-click="login"]');
  submit({email:'a@example.test',password:'secret-test'});
  await tick();
  click('[data-live-click="projects"]');
  await tick();
  assert.match(d.querySelector('main').textContent,/ada-sandbox · 3 istek/);
  click('[data-live-click="home"]');
  click('[data-live-click="logout"]');
  await tick();
  assert.equal(d.querySelector('h1').textContent,'Giriş yap');
  assert.deepEqual(calls.map(c=>c[0]),['/api/auth/me','/api/auth/signup','/api/auth/login','/api/projects','/api/auth/logout']);
  assert.equal(calls[1][1].headers['X-UKUS-Request'],'1');
});
