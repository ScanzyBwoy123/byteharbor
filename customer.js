(() => {
  const SUPABASE_URL = "https://dchmgbhywyvprnhcjuma.supabase.co";
  const SUPABASE_KEY = "sb_publishable_Z7IAXc3Mcot4omAC6Al5EQ_7FR2vk99";
  const NEXABOT_API_BASE = String(window.BYTEHARBOR_NEXABOT_API_BASE || "").replace(/\\/+$/, "");
  const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
  const $ = id => document.getElementById(id);
  let activeUser = null;
  const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
  const dateText = value => value ? new Date(value).toLocaleString() : "Not set";
  const feedback = (id, message, bad=false) => { const node=$(id); if(node){node.textContent=message;node.classList.toggle("is-error",bad);} };
  const statusClass = value => String(value||"pending").toLowerCase().replace(/[^a-z_]/g,"");

  async function showSession(user) {
    activeUser = user || null;
    $("bh-customer-login").hidden = !!user;
    $("bh-customer-dashboard").hidden = !user;
    $("bh-customer-signout").hidden = !user;
    $("bh-customer-email-label").textContent = user ? user.email : "Sign in to manage your service.";
    $("bh-welcome-title").textContent = user ? "Welcome to your workspace" : "Your bot workspace";
    if (user) await loadDashboard(user);
  }

  async function loadDashboard(user) {
    const [profileResult,botsResult,subsResult,supportResult,annResult] = await Promise.all([
      db.from("byteharbor_customer_profiles").select("display_name").eq("user_id",user.id).maybeSingle(),
      db.from("byteharbor_customer_bots").select("id,bot_name,whatsapp_number,status,created_at").eq("owner_id",user.id).order("created_at",{ascending:false}),
      db.from("byteharbor_customer_subscriptions").select("id,plan_name,status,amount_minor,currency,payment_provider,payment_method_label,renewal_at").eq("owner_id",user.id).order("created_at",{ascending:false}),
      db.from("byteharbor_customer_support").select("id,subject,message,status,admin_reply,replied_at,created_at").eq("owner_id",user.id).order("created_at",{ascending:false}).limit(30),
      db.from("byteharbor_announcements").select("id,title,body,category,created_at").eq("published",true).order("created_at",{ascending:false}).limit(20)
    ]);
    if (profileResult.data?.display_name) $("bh-welcome-title").textContent = "Welcome, " + profileResult.data.display_name;
    if (!profileResult.data) {
      const name = user.user_metadata?.full_name || user.email?.split("@")[0] || "";
      await db.from("byteharbor_customer_profiles").upsert({user_id:user.id,display_name:name},{onConflict:"user_id"});
    }
    const bots = botsResult.data || [];
    $("bh-bot-count").textContent = bots.length + (bots.length === 1 ? " bot" : " bots");
    $("bh-customer-bots").innerHTML = botsResult.error
      ? '<div class="bh-customer-empty">Your bot information is temporarily unavailable.</div>'
      : bots.length ? bots.map(bot => '<article class="bh-customer-card" data-bot-id="'+esc(bot.id)+'"><div class="bh-customer-card-head"><div><h3>'+esc(bot.bot_name)+'</h3><div class="bh-customer-meta">WhatsApp: '+esc(bot.whatsapp_number || "Not added")+'</div></div><span class="bh-customer-status '+statusClass(bot.status)+'">'+esc((bot.status||"pending").replaceAll("_"," "))+'</span></div><p class="bh-customer-meta">Connect your WhatsApp account securely using the pairing code below.</p><div class="bh-customer-actions"><button class="quiet-button bh-pair-start" type="button" data-bot-id="'+esc(bot.id)+'">Start WhatsApp pairing</button><button class="quiet-button bh-pair-code" type="button" data-bot-id="'+esc(bot.id)+'">Get pairing code</button></div><p class="bh-feedback bh-pair-feedback" id="bh-pair-feedback-'+esc(bot.id)+'" aria-live="polite"></p><div class="bh-pair-code-display" id="bh-pair-code-'+esc(bot.id)+'" hidden></div></article>').join("")
      : '<div class="bh-customer-empty">No bot has been assigned to this account yet. Contact ByteHarbor support if you have already purchased hosting.</div>';
    const subs = subsResult.data || [];
    $("bh-customer-subscriptions").innerHTML = subsResult.error
      ? '<div class="bh-customer-empty">Subscription information is temporarily unavailable.</div>'
      : subs.length ? subs.map(item => '<article class="bh-customer-card"><div class="bh-customer-card-head"><div><h3>'+esc(item.plan_name)+'</h3><div class="bh-customer-meta">Payment method: '+esc(item.payment_method_label || "Not recorded")+'</div><div class="bh-customer-meta">Provider: '+esc(item.payment_provider || "Not selected")+'</div></div><span class="bh-customer-status '+statusClass(item.status)+'">'+esc(item.status.replaceAll("_"," "))+'</span></div><p class="bh-customer-meta">Amount: '+(item.amount_minor == null ? "Not set" : esc((Number(item.amount_minor)/100).toFixed(2)+" "+item.currency))+'<br>Next renewal: '+esc(dateText(item.renewal_at))+'</p></article>').join("")
      : '<div class="bh-customer-empty">No subscription is linked to this account yet. Your plan and payment details will appear here after setup.</div>';
    const messages = supportResult.data || [];
    $("bh-customer-support-history").innerHTML = supportResult.error
      ? '<p class="bh-muted">Support history is temporarily unavailable.</p>'
      : messages.length ? messages.map(item => '<article class="bh-announcement"><strong>'+esc(item.subject)+'</strong><span class="bh-category">'+esc(item.status)+'</span><p>'+esc(item.message)+'</p><small>'+esc(dateText(item.created_at))+'</small>'+(item.admin_reply?'<div class="bh-customer-reply"><strong>ByteHarbor reply</strong><br>'+esc(item.admin_reply)+'<small>'+esc(dateText(item.replied_at))+'</small></div>':'')+'</article>').join("")
      : '<p class="bh-muted">You have not sent a support request yet.</p>';
    const announcements = annResult.data || [];
    $("bh-customer-announcements").innerHTML = annResult.error
      ? '<p class="bh-muted">Updates are temporarily unavailable.</p>'
      : announcements.length ? announcements.map(item => '<article class="bh-announcement"><span class="bh-category">'+esc(item.category)+'</span><strong>'+esc(item.title)+'</strong><p>'+esc(item.body)+'</p><small>'+esc(dateText(item.created_at))+'</small></article>').join("")
      : '<p class="bh-muted">No announcements have been published yet.</p>';
  }


  async function callNexaBot(botId, action) {
    if (!NEXABOT_API_BASE) throw new Error("Pairing service address is not configured yet.");
    const { data } = await db.auth.getSession();
    const token = data.session?.access_token;
    if (!token) throw new Error("Your sign-in session has expired. Sign in again.");
    const response = await fetch(NEXABOT_API_BASE + "/integrations/byteharbor/v1/bots/" +
      encodeURIComponent(botId) + "/pairing/" + action, {
      method: "POST",
      headers: { "Authorization": "Bearer " + token, "Content-Type": "application/json" }
    });
    let result = {};
    try { result = await response.json(); } catch {}
    if (!response.ok || !result.success) throw new Error(result.error || "Pairing request failed (" + response.status + ").");
    return result;
  }

  $("bh-customer-bots").addEventListener("click", async event => {
    const button = event.target.closest(".bh-pair-start,.bh-pair-code");
    if (!button) return;
    const botId = button.dataset.botId;
    const isStart = button.classList.contains("bh-pair-start");
    const feedbackId = "bh-pair-feedback-" + botId;
    const codeNode = $("bh-pair-code-" + botId);
    button.disabled = true;
    feedback(feedbackId, isStart ? "Starting your secure WhatsApp session…" : "Requesting a pairing code…");
    if (codeNode) { codeNode.hidden = true; codeNode.textContent = ""; }
    try {
      const result = await callNexaBot(botId, isStart ? "start" : "code");
      if (isStart) {
        feedback(feedbackId, "Pairing session started. Wait a moment, then tap Get pairing code.");
      } else {
        const code = String(result.code || "");
        if (!/^[A-Z0-9-]{6,12}$/.test(code)) throw new Error("The runtime returned an invalid pairing code.");
        if (codeNode) { codeNode.textContent = code; codeNode.hidden = false; }
        feedback(feedbackId, "Enter this code in WhatsApp → Linked devices → Link a device → Link with phone number.");
      }
    } catch (error) {
      feedback(feedbackId, error.message || "Could not start pairing. Please try again.", true);
    } finally {
      button.disabled = false;
    }
  });

  $("bh-customer-login-form").addEventListener("submit", async event => {
    event.preventDefault();
    const email = $("bh-customer-login-email").value.trim().toLowerCase();
    const button = event.currentTarget.querySelector('button[type="submit"]');
    button.disabled = true;
    feedback("bh-customer-login-feedback","Sending secure sign-in link…");
    const {error} = await db.auth.signInWithOtp({email,options:{emailRedirectTo:window.location.origin+window.location.pathname}});
    feedback("bh-customer-login-feedback",error ? "Could not send link: "+error.message : "Sign-in link sent. Open your email on this device to continue.",!!error);
    button.disabled = false;
  });
  $("bh-customer-signout").addEventListener("click", async () => {
    const {error} = await db.auth.signOut();
    if (error) feedback("bh-customer-login-feedback","Could not sign out. Please try again.",true);
    else await showSession(null);
  });
  $("bh-customer-support-form").addEventListener("submit", async event => {
    event.preventDefault();
    if (!activeUser) return;
    const form = event.currentTarget;
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    feedback("bh-support-feedback","Sending…");
    const {error} = await db.from("byteharbor_customer_support").insert({owner_id:activeUser.id,subject:$("bh-support-subject").value.trim(),message:$("bh-support-message").value.trim()});
    button.disabled = false;
    if (error) feedback("bh-support-feedback","Could not send message: "+error.message,true);
    else { form.reset(); feedback("bh-support-feedback","Message sent to ByteHarbor support."); await loadDashboard(activeUser); }
  });
  db.auth.onAuthStateChange((_event,session) => { showSession(session?.user || null); });
  db.auth.getSession().then(({data,error}) => {
    if (error) feedback("bh-customer-login-feedback","Could not check sign-in status. Refresh the page.",true);
    showSession(data.session?.user || null);
  });
})();