(() => {
  const {views,draw,input,home,login,back,safe,notice}=window.UKUS.accounts;
  const api=window.UKUS.api;
  const form=(id,op,fields,label)=>`<form data-live="${id}" data-op="${op}">${fields}<button class="btn">${label}</button></form>`;
  const old=input('Mevcut parola','currentPassword','password','autocomplete="current-password"');
  const next=input('Yeni parola','newPassword','password','minlength="10" autocomplete="new-password"');
  views.push({id:'settings',label:'Hesap ayarları',visible:u=>u.kind!=='admin',open(user){
    const name=input('Görünen ad','name','text',`value="${safe(user.name)}"`);
    draw('Hesap ayarları',back+form('settings','password',old+next,'Parolayı değiştir')+
      (user.mustChangePassword?'':form('settings','profile',name,'Adı kaydet')+form('settings','close',old,'Hesabı kapat')));
  },async submit(values,user,f){
    if(f.dataset.op==='close'){
      if(!confirm('Hesabınız kapatılacak. Onaylıyor musunuz?')) return;
      await api('/api/account',{method:'DELETE',body:values}); login(); return;
    }
    const password=f.dataset.op==='password';
    Object.assign(user,await api(password?'/api/account/password':'/api/account',{method:password?'POST':'PATCH',body:values}));
    home();
  }});
  views.push({id:'platform',label:'Sağlayıcılar ve parolalar',visible:u=>u.kind==='admin',open(){
    const create=input('Sağlayıcı adı','name')+input('E-posta','email','email')+input('Kapasite','maxInstances','number','min="1"')+
      input('Başlangıç parolası','password','password','minlength="10"');
    const reset='<label class="field">Hesap türü<select name="kind"><option value="individual">Bireysel</option><option value="organization">Organizasyon üyesi</option><option value="provider">Sağlayıcı</option></select></label>'+
      input('Hesap kimliği','id','text','pattern="[1-9][0-9]*"')+next;
    draw('Platform yönetimi',back+form('platform','create',create,'Sağlayıcı oluştur')+form('platform','reset',reset,'Parolayı sıfırla'));
  },async submit(v,user,f){
    if(f.dataset.op==='create') await api('/api/admin/providers',{method:'POST',body:v});
    else await api('/api/admin/accounts/'+v.kind+'/'+encodeURIComponent(v.id)+'/password',{method:'POST',body:{newPassword:v.newPassword}});
    f.reset(); notice('Kaydedildi.');
  }});
})();
