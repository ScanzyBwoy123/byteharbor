(() => {
  const SUPABASE_URL = "https://dchmgbhywyvprnhcjuma.supabase.co";
  const SUPABASE_KEY = "sb_publishable_Z7IAXc3Mcot4omAC6Al5EQ_7FR2vk99";
  const ADMIN_EMAIL = "Scanzybwoy8@gmail.com".toLowerCase();
  const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
  window.byteharborGetDeveloperAccessToken = async () => {
    const {data:{session}} = await db.auth.getSession();
    if (!session?.access_token || session.user?.email?.toLowerCase() !== ADMIN_EMAIL) return null;
    return session.access_token;
  };
  const $ = id => document.getElementById(id);
  const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
  const dateLabel = value => new Date(value).toLocaleString();
  const feedback = (id, message, bad=false) => { const node=$(id); if(node){node.textContent=message;node.classList.toggle("is-error",bad);} };

  async function loadPublicAnnouncements() {
    const target=$("bh-public-announcements");
    if(!target)return;
    const {data,error}=await db.from("byteharbor_announcements").select("id,title,body,category,created_at").eq("published",true).order("created_at",{ascending:false}).limit(30);
    if(error){target.textContent="Updates are temporarily unavailable.";return;}
    target.innerHTML=data.length?data.map(item=>'<article class="bh-announcement"><span class="bh-category">'+escapeHtml(item.category)+'</span><strong>'+escapeHtml(item.title)+'</strong><p>'+escapeHtml(item.body)+'</p><small>'+escapeHtml(dateLabel(item.created_at))+'</small></article>').join(""):'<p class="bh-muted">No announcements have been published yet.</p>';
  }

  const customerForm=$("bh-customer-form");
  if(customerForm){
  customerForm.addEventListener("submit",async event=>{
    event.preventDefault();
    const form=event.currentTarget;
    const button=form.querySelector('button[type="submit"]');button.disabled=true;feedback("bh-customer-feedback","Sending…");
    const payload={customer_name:$("bh-customer-name").value.trim(),customer_email:$("bh-customer-email").value.trim(),subject:$("bh-customer-subject").value.trim(),message:$("bh-customer-message").value.trim()};
    try {
      const {error}=await db.from("byteharbor_customer_messages").insert(payload);
      if(error) throw error;
      form.reset();
      feedback("bh-customer-feedback","Message sent. The ByteHarbor team has received it.");
    } catch(error) {
      console.error("ByteHarbor message submission failed:",error);
      feedback("bh-customer-feedback","Message could not be sent: "+(error?.message||"connection problem")+". Please try again.",true);
    } finally {
      button.disabled=false;
    }
  });
  }

  async function loadInbox(){
    const target=$("bh-admin-inbox");target.textContent="Loading inbox…";
    const [legacy,support]=await Promise.all([
      db.from("byteharbor_customer_messages").select("*").order("created_at",{ascending:false}).limit(100),
      db.from("byteharbor_customer_support").select("*").order("created_at",{ascending:false}).limit(100)
    ]);
    if(legacy.error && support.error){target.textContent="Could not load messages. Check developer access.";return;}
    const items=[
      ...(legacy.data||[]).map(item=>({...item,_table:"byteharbor_customer_messages"})),
      ...(support.data||[]).map(item=>({...item,customer_name:"Signed-in customer",customer_email:"Account "+String(item.owner_id||"").slice(0,8),_table:"byteharbor_customer_support"}))
    ].sort((a,b)=>new Date(b.created_at)-new Date(a.created_at));
    if(!items.length){target.textContent="No customer messages yet.";return;}
    target.innerHTML=items.map(item=>'<article class="bh-inbox-item" data-id="'+escapeHtml(item.id)+'" data-table="'+item._table+'"><div class="bh-inbox-top"><strong>'+escapeHtml(item.subject)+'</strong><span>'+escapeHtml(item.status)+'</span></div><small>'+escapeHtml(item.customer_name)+' · '+escapeHtml(item.customer_email)+' · '+escapeHtml(dateLabel(item.created_at))+'</small><p>'+escapeHtml(item.message)+'</p><label>Reply to customer</label><textarea class="bh-reply-text" rows="3" maxlength="5000">'+escapeHtml(item.admin_reply||"")+'</textarea><div class="bh-reply-actions"><select class="bh-reply-status"><option value="new" '+(item.status==="new"?"selected":"")+'>New</option><option value="in_progress" '+(item.status==="in_progress"?"selected":"")+'>In progress</option><option value="replied" '+(item.status==="replied"?"selected":"")+'>Replied</option><option value="closed" '+(item.status==="closed"?"selected":"")+'>Closed</option></select><button type="button" class="quiet-button bh-save-reply">Save reply</button></div><small class="bh-reply-feedback" aria-live="polite"></small></article>').join("");
    target.querySelectorAll(".bh-save-reply").forEach(button=>button.addEventListener("click",async()=>{
      const card=button.closest(".bh-inbox-item");const reply=card.querySelector(".bh-reply-text").value.trim();const status=card.querySelector(".bh-reply-status").value;
      button.disabled=true;card.querySelector(".bh-reply-feedback").textContent="Saving…";
      const now=new Date().toISOString();
      const updates={admin_reply:reply,status,updated_at:now,replied_at:reply?now:null};
      const {error}=await db.from(card.dataset.table).update(updates).eq("id",card.dataset.id);
      button.disabled=false;card.querySelector(".bh-reply-feedback").textContent=error?"Save failed. Check developer access.":"Saved.";
    }));
  }
  async function loadAdminAnnouncements(){
    const target=$("bh-admin-announcements");
    const {data,error}=await db.from("byteharbor_announcements").select("*").order("created_at",{ascending:false}).limit(50);
    if(error){target.textContent="Could not load announcements.";return;}
    target.innerHTML=data.length?data.map(item=>'<article class="bh-admin-announcement" data-id="'+escapeHtml(item.id)+'"><div><strong>'+escapeHtml(item.title)+'</strong><small>'+escapeHtml(item.category)+' · '+(item.published?"Published":"Draft")+'</small></div><button type="button" class="quiet-button bh-delete-announcement">Delete</button></article>').join(""):'<p class="bh-muted">No announcements yet.</p>';
    target.querySelectorAll(".bh-delete-announcement").forEach(button=>button.addEventListener("click",async()=>{
      if(!window.confirm("Delete this announcement?"))return;
      const card=button.closest(".bh-admin-announcement");button.disabled=true;
      const {error}=await db.from("byteharbor_announcements").delete().eq("id",card.dataset.id);
      if(error){button.disabled=false;return;}await loadAdminAnnouncements();await loadPublicAnnouncements();
    }));
  }

  async function setAdminSession(session){
    const isAdmin=!!session?.user && session.user.email?.toLowerCase()===ADMIN_EMAIL;
    $("bh-login-area").hidden=isAdmin;$("bh-admin-tools").hidden=!isAdmin;
    $("bh-auth-status").textContent=isAdmin?"Developer signed in":"Signed out";
    if(isAdmin){await Promise.all([loadInbox(),loadAdminAnnouncements()]);}
    else if(session?.user){await db.auth.signOut();feedback("bh-login-feedback","This email is not authorized for ByteHarbor developer access.",true);}
  }

  if($("bh-login-form")) {
  $("bh-login-form").addEventListener("submit",async event=>{
    event.preventDefault();const email=$("bh-admin-email").value.trim().toLowerCase();
    if(email!==ADMIN_EMAIL){feedback("bh-login-feedback","Use the authorized developer email.",true);return;}
    feedback("bh-login-feedback","Sending secure sign-in link…");
    const {error}=await db.auth.signInWithOtp({email,options:{emailRedirectTo:window.location.origin+window.location.pathname+"#developer-messaging"}});
    feedback("bh-login-feedback",error?"Could not send sign-in link: "+error.message:"Sign-in link sent. Open the email on this device to continue.",!!error);
  });
  $("bh-refresh-admin").addEventListener("click",()=>{loadInbox();loadAdminAnnouncements();});
  $("bh-sign-out").addEventListener("click",async()=>{await db.auth.signOut();});
  $("bh-announcement-form").addEventListener("submit",async event=>{
    event.preventDefault();const form=event.currentTarget;const button=form.querySelector('button[type="submit"]');button.disabled=true;feedback("bh-announcement-feedback","Publishing…");
    const {error}=await db.from("byteharbor_announcements").insert({title:$("bh-announcement-title").value.trim(),category:$("bh-announcement-category").value,body:$("bh-announcement-body").value.trim(),published:true});
    button.disabled=false;
    if(error){feedback("bh-announcement-feedback","Could not publish. Confirm developer sign-in.",true);return;}
    form.reset();feedback("bh-announcement-feedback","Announcement published.");await Promise.all([loadAdminAnnouncements(),loadPublicAnnouncements()]);
  });
  db.auth.onAuthStateChange((_event,session)=>{setAdminSession(session);});
  db.auth.getSession().then(({data})=>setAdminSession(data.session));
  }
  if($("bh-public-announcements"))loadPublicAnnouncements();
})();