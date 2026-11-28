/* ===== 裂界竞技场 · 账号系统前端 ===== */
(function () {
  'use strict';

  var SITEKEY = '1x00000000000000000000AA'; /* 官方测试站点密钥，正式上线请换成自己的 */
  var state = { user: null, mode: 'login', token: null, widget: null, busy: false, guest: false };

  var $ = function (s) { return document.querySelector(s); };

  /* ---------- DOM ---------- */
  var gate = document.createElement('div');
  gate.id = 'authGate';
  gate.innerHTML =
    '<div class="agCard">' +
      '<div class="agKicker">RIFT ARENA // OPERATOR ACCESS</div>' +
      '<h2 class="agTitle">接入 <b>裂界</b></h2>' +
      '<div class="agSub">注册或登录后进入竞技场</div>' +
      '<div class="agTabs"><b data-tab="login" class="on">登 录</b><b data-tab="reg">注 册</b></div>' +
      '<div class="agField"><span>用户名 / USERNAME</span><input id="agUser" maxlength="16" autocomplete="username" spellcheck="false"></div>' +
      '<div class="agField"><span>密码 / PASSWORD</span><input id="agPass" type="password" maxlength="72" autocomplete="current-password"></div>' +
      '<div id="agTs"></div>' +
      '<button class="agBtn" id="agGo">进 入 竞 技 场</button>' +
      '<div class="agMsg" id="agMsg"></div>' +
      '<div class="agAlt"><a id="agGuest">游客试玩</a>　·　<span id="agTip">账号仅用于保存战绩</span></div>' +
      '<div class="agFoot">受 Cloudflare Turnstile 人机验证保护 · 密码经 PBKDF2 加盐存储</div>' +
    '</div>';
  document.body.appendChild(gate);
  gate.classList.add('on');   /* 先挡住，等 /api/me 确认身份再放行 */

  var chip = document.createElement('div');
  chip.id = 'agChip';
  chip.innerHTML = '<span>OPERATOR</span><b id="chipName">-</b><i id="chipRec">0W-0L</i><a id="agOut">退出</a>';
  document.body.appendChild(chip);

  var elUser = $('#agUser'), elPass = $('#agPass'), elMsg = $('#agMsg'), elGo = $('#agGo');

  /* ---------- 工具 ---------- */
  function msg(text, kind) {
    elMsg.textContent = text || '';
    elMsg.className = 'agMsg' + (kind ? ' ' + kind : '');
  }

  function api(path, body) {
    return fetch(path, {
      method: body ? 'POST' : 'GET',
      credentials: 'same-origin',
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined
    }).then(function (r) {
      return r.json().catch(function () { return { ok: false, error: '网络异常' }; });
    });
  }

  function setChip(u) {
    if (!u) { chip.classList.remove('on'); return; }
    $('#chipName').textContent = u.username;
    $('#chipRec').textContent = (u.wins || 0) + 'W-' + (u.losses || 0) + 'L';
    chip.classList.add('on');
  }

  /* ---------- Turnstile ---------- */
  function mountTurnstile() {
    if (!window.turnstile) return;
    if (state.widget !== null) { try { window.turnstile.reset(state.widget); } catch (e) {} return; }
    state.widget = window.turnstile.render('#agTs', {
      sitekey: SITEKEY,
      theme: 'dark',
      callback: function (t) { state.token = t; },
      'expired-callback': function () { state.token = null; },
      'error-callback': function () { state.token = null; }
    });
  }

  var tsTimer = setInterval(function () {
    if (window.turnstile) { clearInterval(tsTimer); mountTurnstile(); }
  }, 200);
  setTimeout(function () {
    clearInterval(tsTimer);
    if (!window.turnstile) msg('人机验证组件未加载，可先「游客试玩」', 'err');
  }, 9000);

  /* ---------- 提交 ---------- */
  function submit() {
    if (state.busy) return;
    var username = (elUser.value || '').trim();
    var password = elPass.value || '';
    if (!username) { msg('请输入用户名', 'err'); elUser.focus(); return; }
    if (password.length < 6) { msg('密码至少 6 位', 'err'); elPass.focus(); return; }
    if (!state.token) { msg('请先完成人机验证', 'err'); mountTurnstile(); return; }

    state.busy = true;
    elGo.disabled = true;
    msg(state.mode === 'login' ? '正在登录…' : '正在创建账号…');

    api('/api/' + (state.mode === 'login' ? 'login' : 'register'),
        { username: username, password: password, token: state.token })
      .then(function (res) {
        state.busy = false;
        elGo.disabled = false;
        if (!res.ok) {
          msg(res.error || '操作失败', 'err');
          state.token = null;
          if (window.turnstile && state.widget !== null) { try { window.turnstile.reset(state.widget); } catch (e) {} }
          return;
        }
        state.user = res.user;
        enterGame();
        msg('欢迎，' + res.user.username, 'ok');
      })
      .catch(function () {
        state.busy = false; elGo.disabled = false;
        msg('网络异常，请重试', 'err');
      });
  }

  elGo.addEventListener('click', submit);
  elPass.addEventListener('keydown', function (e) { if (e.key === 'Enter') submit(); });
  elUser.addEventListener('keydown', function (e) { if (e.key === 'Enter') elPass.focus(); });

  document.querySelectorAll('.agTabs b').forEach(function (b) {
    b.addEventListener('click', function () {
      state.mode = b.dataset.tab;
      document.querySelectorAll('.agTabs b').forEach(function (x) { x.classList.toggle('on', x === b); });
      elPass.setAttribute('autocomplete', state.mode === 'login' ? 'current-password' : 'new-password');
      elGo.textContent = state.mode === 'login' ? '登 录 并 进 入' : '注 册 并 进 入';
      $('#agTip').textContent = state.mode === 'login' ? '账号仅用于保存战绩' : '用户名 3–16 位，支持中英文';
      msg('');
    });
  });

  $('#agGuest').addEventListener('click', function () {
    state.guest = true;
    enterGame();
  });

  $('#agOut').addEventListener('click', function () {
    api('/api/logout', {}).then(function () {
      state.user = null;
      setChip(null);
      location.reload();
    });
  });

  /* 输入框获得焦点时，拦截键盘事件，避免被游戏主循环吃掉 */
  ['keydown', 'keyup', 'keypress'].forEach(function (t) {
    window.addEventListener(t, function (e) {
      var a = document.activeElement;
      if (a && gate.contains(a)) e.stopPropagation();
    }, true);
  });

  /* 对局中隐藏右上角账号条，避免遮挡 P2 头像 */
  setInterval(function () {
    if (!window.App) return;
    var hide = App.screen === 'fight' || App.screen === 'pause';
    chip.style.display = hide ? 'none' : '';
  }, 400);

  /* ---------- 进入游戏 ---------- */
  function enterGame() {
    gate.classList.remove('on');
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    setChip(state.user);
    document.documentElement.classList.add('authed');
    if (window.Auth && window.Auth.onEnter) window.Auth.onEnter(state.user);
  }

  /* ---------- 战绩上报 ---------- */
  function reportResult() {
    if (!state.user || state.guest) return;
    if (!window.G || !G.winner || !G.p1) return;
    if (App.mode === 'versus') return;
    var win = G.winner === G.p1;
    api('/api/result', { win: win, character: G.p1.def && G.p1.def.id, opponent: G.p2.def && G.p2.def.id })
      .then(function (res) {
        if (res && res.ok) {
          state.user.wins = res.wins; state.user.losses = res.losses;
          setChip(state.user);
        }
      })
      .catch(function () {});
  }

  /* ---------- 启动 ---------- */
  function boot() {
    msg('正在验证会话…');
    elGo.disabled = true;
    api('/api/me').then(function (res) {
      if (res && res.ok && res.user) { state.user = res.user; enterGame(); return; }
      openGate();
    }).catch(openGate);
  }

  function openGate() {
    gate.classList.add('on');
    elGo.disabled = false;
    msg('');
    mountTurnstile();
    elUser.focus();
  }

  window.Auth = {
    state: state,
    user: function () { return state.user; },
    submit: submit,
    onEnter: function () {}
  };

  /* 等游戏主循环起来再挂对局钩子 */
  var hooked = false;
  var ht = setInterval(function () {
    if (window.App && App.onMatchEnd && !hooked) {
      hooked = true;
      clearInterval(ht);
      var orig = App.onMatchEnd;
      App.onMatchEnd = function () { orig.call(this); reportResult(); };
      boot();
    }
  }, 100);
})();
