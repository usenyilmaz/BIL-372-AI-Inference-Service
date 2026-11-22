(() => {
  const {views,draw,input,back,safe} = window.UKUS.accounts;
  const api=window.UKUS.api;
  const field = (label,name,options) => `<label class="field">${label}<select name="${name}">${options}</select></label>`;
  const roles = field('Rol','role','<option value="developer">Geliştirici</option><option value="viewer">Görüntüleyici</option><option value="admin">Yönetici</option>');
  const form = (view,op,fields,label) => `<form data-live="${view}" data-op="${op}">${fields}<button class="btn">${label}</button></form>`;
  const option = x=>`<option value="${safe(x.id)}">${safe(x.name || x.fullName)}</option>`;
  const typed = user=>!user.mustChangePassword && ['organization','individual'].includes(user.kind);
  async function list(path,format){
    try { return format(await api(path)); }
    catch(e){if(e.status===501) return safe(e.message); throw e;}
  }
  async function projects(user){
    const rows=await list('/api/projects',items=>items.map(p=>`<li>${safe(p.name)} · ${safe(p.requests)} istek · $${safe(p.cost)}</li>`).join(''));
    const teams=user.kind==='organization'?await api('/api/org/teams'):[];
    const create=user.role==='viewer'?'':form('projects','create',input('Proje adı','name')+
      teams.map(t=>`<label><input type="checkbox" name="teamIds" value="${safe(t.id)}">${safe(t.name)}</label>`).join(''),'Proje oluştur');
    draw('Projeler',back+`<ul>${rows}</ul>`+create);
  }
  views.push({id:'projects',label:'Projeler',visible:typed,open:projects,async submit(v,user,f){
    await api('/api/projects',{method:'POST',body:{name:v.name,teamIds:new FormData(f).getAll('teamIds')}});
    await projects(user);
  }});

  async function organization(user,team=''){
    const org=await api('/api/org');
    const teams=await api('/api/org/teams');
    let members=[];
    const rows=await list('/api/org/members'+(team?'?team='+encodeURIComponent(team):''),items=>{
      members=items;
      return items.map(m=>`<li>${safe(m.fullName)} · ${safe(m.email)} · ${safe(m.role)}</li>`).join('');
    });
    const teamField=field('Takım','teamId',teams.map(option).join(''));
    const memberField=field('Üye','userId',members.map(option).join(''));
    const edit=(op,fields,label)=>form('organization',op,fields,label);
    const management=user.role!=='admin'?'':[
      edit('org',input('Organizasyon adı','name'),'Adı değiştir'),
      edit('team',input('Takım adı','name'),'Takım oluştur'),
      teams.length?edit('rename',teamField+input('Yeni takım adı','name'),'Takımı güncelle'):'',
      teams.length?edit('delete',teamField,'Takımı sil'):'',
      edit('member',input('Ad soyad','fullName')+input('E-posta','email','email')+input('Geçici parola','password','password','minlength="10"')+roles,'Üye ekle'),
      members.length?edit('role',memberField+roles,'Rolü değiştir'):'',
      members.length?edit('remove',memberField,'Üyeyi çıkar'):'',
      teams.length && members.length?edit('link',teamField+memberField,'Takıma ekle'):''
    ].join('');
    draw(org.name,back+`<h2>Takımlar</h2><ul>${teams.map(t=>'<li>'+safe(t.name)+'</li>').join('')}</ul><h2>Üyeler</h2>`+
      edit('filter',field('Takım filtresi','teamId','<option value="">Tümü</option>'+teams.map(option).join('')),'Filtrele')+
      `<ul>${rows}</ul>`+management);
  }
  views.push({id:'organization',label:'Organizasyon',visible:u=>typed(u)&&u.kind==='organization',open:organization,
    async submit(v,user,f){
      const op=f.dataset.op;
      if(op==='filter') return organization(user,v.teamId);
      const team='/api/org/teams/'+encodeURIComponent(v.teamId);
      const member='/api/org/members/'+encodeURIComponent(v.userId);
      const actions={
        org:['PATCH','/api/org',{name:v.name}],team:['POST','/api/org/teams',{name:v.name}],
        rename:['PATCH',team,{name:v.name}],delete:['DELETE',team],member:['POST','/api/org/members',v],
        role:['PATCH',member,{role:v.role}],remove:['DELETE',member],link:['POST',team+'/members',{userId:v.userId}]
      };
      if(['delete','remove'].includes(op) && !window.confirm('Bu işlemi onaylıyor musunuz?')) return;
      const [method,path,body]=actions[op];
      await api(path,{method,body});
      await organization(user);
    }});
})();
