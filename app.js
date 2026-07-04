/**
 * 炸金花 - 前端主逻辑
 * 事件命名: kebab-case，游戏操作统一用 player-action
 */

// ==================== 配置 ====================
// 自动检测环境：本地开发同源连接，线上部署连接 Railway 后端
const SERVER_URL = (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
  ? ''
  : 'https://striking-nature-production-a84e.up.railway.app';

// ==================== 全局状态 ====================

const state = {
  socket: null,
  connected: false,
  nickname: '',
  socketId: '',
  oldSocketId: '',
  currentRoomId: '',
  currentPage: 'home',
  room: null,
  myCards: null,
  hasLooked: false,
  isMyTurn: false,
  currentTurnSocketId: '',
  dealerSocketId: '',
  gameOver: false,
  cardsDealt: false,
  reconnectInfo: null
};

// ==================== DOM引用缓存 ====================

const $ = (sel) => document.querySelector(sel);

const dom = {
  homePage: $('#home-page'),
  roomPage: $('#room-page'),
  gamePage: $('#game-page'),
  nicknameInput: $('#nickname-input'),
  roomIdInput: $('#room-id-input'),
  btnCreateRoom: $('#btn-create-room'),
  btnJoinRoom: $('#btn-join-room'),
  btnRefreshRooms: $('#btn-refresh-rooms'),
  roomList: $('#room-list'),
  connectionStatus: $('#connection-status'),
  displayRoomId: $('#display-room-id'),
  roomPlayers: $('#room-players'),
  roomSettings: $('#room-settings'),
  roomBaseAnte: $('#room-base-ante'),
  roomMaxPlayers: $('#room-max-players'),
  btnStartGame: $('#btn-start-game'),
  btnBackHome: $('#btn-back-home'),
  btnLeaveRoom: $('#btn-leave-room'),
  btnCopyRoom: $('#btn-copy-room'),
  roomChatMessages: $('#room-chat-messages'),
  roomChatInput: $('#room-chat-input'),
  btnRoomChatSend: $('#btn-room-chat-send'),
  gameChatSidebar: $('#game-chat-sidebar'),
  gameChatMessages: $('#game-chat-messages'),
  gameChatInput: $('#game-chat-input'),
  btnGameChatSend: $('#btn-game-chat-send'),
  gameRoomId: $('#game-room-id'),
  gamePot: $('#game-pot'),
  gameRound: $('#game-round'),
  opponentsArea: $('#opponents-area'),
  myCards: $('#my-cards'),
  myHandInfo: $('#my-hand-info'),
  dealerIndicator: $('#dealer-indicator'),
  // 游戏操作
  actionArea: $('#action-area'),
  btnLook: $('#btn-look'),
  btnCall: $('#btn-call'),
  btnRaise: $('#btn-raise'),
  btnCompare: $('#btn-compare'),
  btnFold: $('#btn-fold'),
  // 旁观操作
   spectatorBar: $('#spectator-bar'),
   spectatorHint: $('#spectator-hint'),
   btnBackRoom: $('#btn-back-room'),
   btnLeaveRoom: $('#btn-leave-room'),
   // 弹窗
   raiseModal: $('#raise-modal'),
  raiseOptions: $('#raise-options'),
  btnCancelRaise: $('#btn-cancel-raise'),
  compareModal: $('#compare-modal'),
  compareOptions: $('#compare-options'),
  btnCancelCompare: $('#btn-cancel-compare'),
  gameOverModal: $('#game-over-modal'),
  gameOverTitle: $('#game-over-title'),
  gameOverDetail: $('#game-over-detail'),
  btnGameOverOk: $('#btn-game-over-ok'),
  lookModal: $('#look-modal'),
  lookCards: $('#look-cards'),
  lookHandInfo: $('#look-hand-info'),
  btnCloseLook: $('#btn-close-look'),
  toast: $('#toast'),
  // 入房审批弹窗
  approvalModal: $('#approval-modal'),
  approvalNickname: $('#approval-nickname'),
  approvalQueueCount: $('#approval-queue-count'),
  btnApprove: $('#btn-approve'),
  btnReject: $('#btn-reject')
};

// ==================== 初始化 ====================

function init() {
  // 微信浏览器兼容：禁止分享
  if (typeof WeixinJSBridge !== 'undefined') {
    try { WeixinJSBridge.call('hideOptionMenu'); } catch (e) { /* ignore */ }
  }
  document.addEventListener('WeixinJSBridgeReady', () => {
    try { WeixinJSBridge.call('hideOptionMenu'); } catch (e) { /* ignore */ }
  });

  const savedName = localStorage.getItem('zjh_nickname');
  if (savedName) dom.nicknameInput.value = savedName;

  const savedReconnect = localStorage.getItem('zjh_reconnect');
  if (savedReconnect) {
    try {
      state.reconnectInfo = JSON.parse(savedReconnect);
      dom.nicknameInput.value = state.reconnectInfo.nickname || '';
    } catch (e) { /* ignore */ }
  }

  connectServer();
  bindEvents();
}

// ==================== Socket 连接 ====================

function connectServer() {
  state.socket = io(SERVER_URL, {
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000
  });

  state.socket.on('connect', () => {
    state.connected = true;
    state.socketId = state.socket.id;
    dom.connectionStatus.textContent = '已连接服务器';
    dom.connectionStatus.className = 'status-connected';

    if (state.reconnectInfo && !state.currentRoomId) {
      autoReconnect();
    } else {
      refreshRoomList();
    }
  });

  state.socket.on('disconnect', () => {
    state.connected = false;
    dom.connectionStatus.textContent = '连接断开，重连中...';
    dom.connectionStatus.className = 'status-disconnected';
  });

  state.socket.on('connect_error', () => {
    dom.connectionStatus.textContent = '连接失败';
    dom.connectionStatus.className = 'status-disconnected';
  });

  registerSocketEvents();
}

function autoReconnect() {
  const info = state.reconnectInfo;
  state.oldSocketId = info.oldSocketId;

  state.socket.emit('reconnect', {
    roomId: info.roomId,
    oldSocketId: info.oldSocketId
  }, (res) => {
    if (res.success) {
      state.nickname = info.nickname;
      state.socketId = res.socketId;
      state.currentRoomId = info.roomId;
      state.room = res.room;
      state.reconnectInfo = null;
      localStorage.removeItem('zjh_reconnect');

      if (res.room.status !== 'waiting') {
        showPage('game');
        state.socket.emit('get-room-state', { roomId: info.roomId }, (r) => {
          if (r.success) {
            updateGameFromRoomState(r.room);
            // 重连后如果是旁观模式（已被离线弃牌），显示提示
            if (res.spectatorMode) {
              showToast('你已离线弃牌，当前为旁观模式', '');
              dom.actionArea.style.opacity = '0.5';
              dom.actionArea.style.pointerEvents = 'none';
              dom.myHandInfo.textContent = '已离线弃牌 · 旁观模式';
            }
          }
        });
      } else {
        showPage('room');
        renderRoomPlayers(res.room);
        renderRoomSettings(res.room);
        updateStartButton(res.room);
      }
      showToast('已重新连接', 'success');
    } else {
      state.reconnectInfo = null;
      localStorage.removeItem('zjh_reconnect');
      refreshRoomList();
    }
  });
}

function registerSocketEvents() {
  const s = state.socket;

  s.on('room-update', (data) => {
    state.room = data.room;
    state.dealerSocketId = data.room.dealerSocketId || '';
    if (state.currentPage === 'room') {
      renderRoomPlayers(data.room);
      renderRoomSettings(data.room);
      updateStartButton(data.room);
    }
    if (state.currentPage === 'game') {
      updateGameFromRoomState(data.room);
    }
  });

  s.on('player-joined', (data) => {
    if (state.currentPage === 'room') {
      addChatMessage('系统', `${data.player.nickname} 加入了房间`);
    }
  });

  s.on('player-left', (data) => {
    if (state.currentPage === 'room') {
      addChatMessage('系统', `${data.nickname} 离开了房间`);
    }
  });

  s.on('player-disconnected', (data) => {
    addChatMessage('系统', `${data.nickname} 掉线了（30秒内可重连）`);
  });

  s.on('player-reconnected', (data) => {
    if (data.spectatorMode) {
      addChatMessage('系统', `${data.player.nickname} 重新连接（旁观模式）`);
    } else {
      addChatMessage('系统', `${data.player.nickname} 重新连接`);
    }
  });

  // 房主收到入房申请
  s.on('join-request', (data) => {
    if (state.currentPage === 'room' && state.room && state.room.hostSocketId === state.socketId) {
      showApprovalModal(data);
    }
  });

  // 入房申请被同意
  s.on('join-approved', (data) => {
    onEnterRoom(data);
    showToast('房主已同意，进入房间', 'success');
  });

  // 入房申请被拒绝
  s.on('join-rejected', (data) => {
    showToast(data.message || '房主拒绝了你的入房申请', 'error');
  });

  // 游戏开始：收到手牌
  s.on('your-cards', (data) => {
    state.myCards = data.cards;
    state.hasLooked = false;
  });

  // 游戏开始：收到游戏状态
  s.on('game-start', (data) => {
    state.isMyTurn = (data.currentSocketId === state.socketId);
    state.currentTurnSocketId = data.currentSocketId;
    state.dealerSocketId = data.dealerSocketId || '';
    state.gameOver = false;
    state.cardsDealt = false;
    state.room = data.room;

    showPage('game');
    updateGameTopBar(data.pot, 1);
    renderMyCards(false);
    renderOpponentsFromState(data.room);
    updateActionButtons();
    dom.myHandInfo.textContent = '';
    dom.dealerIndicator.style.display = (data.dealerSocketId === state.socketId) ? 'block' : 'none';
  });

  // 游戏状态更新
  s.on('game-state-update', (data) => {
    if (state.currentPage === 'game') {
      updateGameFromRoomState(data.room);
    }
  });

  s.on('player-looked', (data) => {
    if (state.currentPage === 'game') {
      renderOpponentsFromState(state.room);
    }
  });

  // 回合更新
  s.on('round-update', (data) => {
    state.currentTurnSocketId = data.currentSocketId;
    state.isMyTurn = (data.currentSocketId === state.socketId);

    updateGameTopBar(data.pot, data.roundNumber);
    updateActionButtons();
    renderOpponentsFromState(state.room);

    if (data.action === 'kai-pai') {
      showToast(`${getPlayerName(data.winnerId)} 战胜了 ${getPlayerName(data.loserId)}`, '');
    }
    if (data.action === 'qi-pai') {
      showToast(`${getPlayerName(data.foldedSocketId)} 弃牌了`, '');
    }
  });

  // 游戏结束
  s.on('game-over', (data) => {
    state.gameOver = true;
    state.isMyTurn = false;
    state.dealerSocketId = data.nextDealerSocketId || data.currentDealerSocketId || '';
    updateActionButtons();
    showGameOverModal(data);
  });

  s.on('chat-message', (data) => {
    if (state.currentPage === 'room' || state.currentPage === 'game') {
      addChatMessage(data.nickname, data.message);
    }
  });
}

// ==================== 页面切换 ====================

function showPage(page) {
  state.currentPage = page;
  dom.homePage.classList.toggle('active', page === 'home');
  dom.roomPage.classList.toggle('active', page === 'room');
  dom.gamePage.classList.toggle('active', page === 'game');
}

// ==================== 事件绑定 ====================

function bindEvents() {
  dom.btnCreateRoom.addEventListener('click', () => {
    const nickname = getNickname();
    if (!nickname) return;
    state.nickname = nickname;

    state.socket.emit('create-room', { nickname }, (res) => {
      if (res.error) return showToast(res.error, 'error');
      onEnterRoom(res);
    });
  });

  dom.btnJoinRoom.addEventListener('click', () => {
    const nickname = getNickname();
    const roomId = dom.roomIdInput.value.trim();
    if (!nickname) return;
    if (!roomId) return showToast('请输入房间号', 'error');
    state.nickname = nickname;

    state.socket.emit('join-room', { roomId, nickname }, (res) => {
      if (res.error) return showToast(res.error, 'error');
      showToast('已发送入房申请，等待房主审批', 'success');
    });
  });

  dom.btnRefreshRooms.addEventListener('click', refreshRoomList);
  dom.btnBackHome.addEventListener('click', leaveAndGoHome);
  dom.btnLeaveRoom.addEventListener('click', leaveAndGoHome);

  dom.btnCopyRoom.addEventListener('click', () => {
    copyToClipboard(state.currentRoomId);
    showToast('房间号已复制', 'success');
  });

  dom.btnStartGame.addEventListener('click', () => {
    state.socket.emit('start-game', { roomId: state.currentRoomId }, (res) => {
      if (res.error) return showToast(res.error, 'error');
    });
  });

  dom.btnRoomChatSend.addEventListener('click', sendChatMessage);
  dom.roomChatInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') sendChatMessage();
  });

  dom.btnGameChatSend.addEventListener('click', sendChatMessage);
  dom.gameChatInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') sendChatMessage();
  });

  dom.btnLook.addEventListener('click', () => emitAction('kan-pai'));
  dom.btnCall.addEventListener('click', () => emitAction('gen-zhu'));
  dom.btnRaise.addEventListener('click', handleRaise);
  dom.btnCompare.addEventListener('click', handleCompare);
  dom.btnFold.addEventListener('click', () => emitAction('qi-pai'));

  // 旁观操作按钮
  dom.btnBackRoom.addEventListener('click', goBackToRoom);
  dom.btnLeaveRoom.addEventListener('click', leaveRoomFromSpectator);

  dom.btnCancelRaise.addEventListener('click', () => dom.raiseModal.classList.remove('show'));
  dom.btnCancelCompare.addEventListener('click', () => dom.compareModal.classList.remove('show'));
  dom.btnCloseLook.addEventListener('click', () => dom.lookModal.classList.remove('show'));

  dom.btnGameOverOk.addEventListener('click', () => {
    dom.gameOverModal.classList.remove('show');
    state.myCards = null;
    state.hasLooked = false;
    state.isMyTurn = false;
    state.gameOver = false;
    state.room = null;
    dom.dealerIndicator.style.display = 'none';
    showPage('room');
    state.socket.emit('get-room-state', { roomId: state.currentRoomId }, (res) => {
      if (res.success) {
        state.room = res.room;
        state.dealerSocketId = res.room.dealerSocketId || '';
        renderRoomPlayers(res.room);
        renderRoomSettings(res.room);
        updateStartButton(res.room);
      }
    });
  });

  dom.roomIdInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') dom.btnJoinRoom.click();
  });
  dom.nicknameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') dom.btnCreateRoom.click();
  });

  dom.roomList.addEventListener('click', (e) => {
    const item = e.target.closest('.room-item');
    if (!item) return;
    const roomId = item.dataset.roomId;
    if (roomId) {
      dom.roomIdInput.value = roomId;
      dom.btnJoinRoom.click();
    }
  });

  window.addEventListener('beforeunload', () => {
    if (state.currentRoomId) saveReconnectInfo();
  });

  // 入房审批按钮
  dom.btnApprove.addEventListener('click', handleApprove);
  dom.btnReject.addEventListener('click', handleReject);
}

function onEnterRoom(res) {
  state.socketId = res.socketId;
  state.currentRoomId = res.room.id;
  state.room = res.room;
  state.dealerSocketId = res.room.dealerSocketId || '';
  saveReconnectInfo();
  showPage('room');
  dom.displayRoomId.textContent = res.room.id;
  renderRoomPlayers(res.room);
  renderRoomSettings(res.room);
  updateStartButton(res.room);
  addChatMessage('系统', `欢迎进入房间 ${res.room.id}`);
}

/**
 * 统一游戏操作发送
 */
function emitAction(action, extra = {}) {
  state.socket.emit('player-action', {
    roomId: state.currentRoomId,
    action,
    ...extra
  }, (res) => {
    if (res.error) return showToast(res.error, 'error');

    if (action === 'kan-pai' && res.success) {
      state.hasLooked = true;
      state.myCards = res.cards;
      renderMyCards(true);
      updateActionButtons();
      dom.lookCards.innerHTML = res.cardNames.map((name, i) => renderCardHTML(res.cards[i])).join('');
      dom.lookHandInfo.textContent = res.handName;
      dom.lookModal.classList.add('show');
    }

    if (action === 'gen-zhu' || action === 'meng-bet' || action === 'jia-zhu' ||
        action === 'kai-pai' || action === 'qi-pai') {
      state.isMyTurn = false;
      updateActionButtons();
    }

    if (action === 'qi-pai' && res.success) {
      state.hasLooked = false;
      state.myCards = null;
      renderMyCards(false);
    }
  });
}

// ==================== 房间列表 ====================

function refreshRoomList() {
  if (!state.connected) return;
  state.socket.emit('get-room-list', {}, (res) => {
    if (res.error) return;
    renderRoomList(res.rooms);
  });
}

function renderRoomList(rooms) {
  if (!rooms || rooms.length === 0) {
    dom.roomList.innerHTML = '<div class="empty-state">暂无房间，快来创建吧</div>';
    return;
  }
  dom.roomList.innerHTML = rooms.map(r => `
    <div class="room-item" data-room-id="${r.roomId}">
      <div>
        <div class="room-item-id">${r.roomId}</div>
        <div class="room-item-info">底注 ${r.baseAnte} · ${r.playerCount}/${r.maxPlayers}人</div>
      </div>
      <span class="room-item-badge ${r.status !== 'waiting' ? 'badge-playing' : 'badge-waiting'}">
        ${r.status !== 'waiting' ? '游戏中' : '等待中'}
      </span>
    </div>
  `).join('');
}

// ==================== 房间大厅 ====================

function renderRoomPlayers(room) {
  const players = Object.values(room.players);
  const dealerId = room.dealerSocketId || '';
  dom.roomPlayers.innerHTML = players.map(p => `
    <div class="player-seat ${p.socketId === room.hostSocketId ? 'host' : ''} ${p.socketId === dealerId ? 'dealer' : ''} ${!p.isOnline ? 'disconnected' : ''}">
      <div class="player-seat-avatar">${p.nickname.charAt(0).toUpperCase()}</div>
      <div class="player-seat-name">${escapeHtml(p.nickname)}</div>
      <div style="font-size:11px;color:var(--neon-yellow);">${p.chips} 筹码</div>
      ${p.socketId === room.hostSocketId ? '<div class="player-seat-badge">房主</div>' : ''}
      ${p.socketId === dealerId ? '<div class="player-seat-badge dealer-seat-badge">庄家</div>' : ''}
      ${!p.isOnline ? '<div class="player-seat-badge" style="color:#e74c3c">已掉线</div>' : ''}
    </div>
  `).join('');
  dom.displayRoomId.textContent = room.id;
}

function renderRoomSettings(room) {
  const isHost = room.hostSocketId === state.socketId;
  dom.roomSettings.style.display = isHost ? 'flex' : 'none';
  dom.roomBaseAnte.textContent = room.baseAnte;
  dom.roomMaxPlayers.textContent = room.maxPlayers;
}

function updateStartButton(room) {
  const isHost = room.hostSocketId === state.socketId;
  const onlineCount = Object.values(room.players).filter(p => p.isOnline).length;
  dom.btnStartGame.style.display = isHost ? 'block' : 'none';
  dom.btnStartGame.disabled = onlineCount < 2;
  dom.btnStartGame.textContent = onlineCount >= 2
    ? `开始游戏（${onlineCount}人在线）`
    : '开始游戏（至少2人在线）';
}

function sendChatMessage() {
  const input = state.currentPage === 'game' ? dom.gameChatInput : dom.roomChatInput;
  const msg = input.value.trim();
  if (!msg) return;
  input.value = '';
  state.socket.emit('chat-message', {
    roomId: state.currentRoomId,
    nickname: state.nickname,
    message: msg
  });
}

function addChatMessage(nickname, message) {
  // 写入房间大厅聊天区
  appendToChatContainer(dom.roomChatMessages, nickname, message);
  // 同时写入游戏聊天区
  appendToChatContainer(dom.gameChatMessages, nickname, message);
}

function appendToChatContainer(container, nickname, message) {
  if (!container) return;
  const div = document.createElement('div');
  div.className = 'chat-msg';
  if (nickname === '系统') {
    div.innerHTML = `<span class="chat-msg-system">系统：${escapeHtml(message)}</span>`;
  } else {
    div.innerHTML = `<span class="chat-msg-name">${escapeHtml(nickname)}：</span>${escapeHtml(message)}`;
  }
  container.appendChild(div);
  container.scrollTop = container.scrollHeight;
}

// ==================== 游戏界面 ====================

function calcPot(room) {
  if (!room || !room.gameState) return 0;
  return room.gameState.pot || 0;
}

function updateGameTopBar(pot, round) {
  dom.gamePot.textContent = pot || 0;
  dom.gameRound.textContent = round || 0;
  dom.gameRoomId.textContent = state.currentRoomId;
}

function renderMyCards(looked) {
  if (!state.myCards || state.myCards.length === 0) {
    dom.myCards.innerHTML = '';
    return;
  }

  const suitSymbols = { 0: '♠', 1: '♥', 2: '♣', 3: '♦' };
  const suitNames = { 0: 'spade', 1: 'heart', 2: 'club', 3: 'diamond' };
  const rankNames = ['', '', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];

  dom.myCards.innerHTML = state.myCards.map(c => {
    const isRed = c.suit === 1 || c.suit === 3;
    const permClass = looked ? ' permanent' : '';
    return `
      <div class="card-flip-container${state.cardsDealt ? ' dealt' : ''}" data-card-press>
        <div class="card-flip-inner${permClass}">
          <div class="card card-front ${suitNames[c.suit]} ${isRed ? 'red' : ''}">
            <span class="card-rank">${rankNames[c.rank]}</span>
            <span class="card-suit">${suitSymbols[c.suit]}</span>
          </div>
          <div class="card card-back">?</div>
        </div>
      </div>`;
  }).join('');

  state.cardsDealt = true;

  if (!looked) bindCardPressEvents();
}

/**
 * 按压查看：touch/mouse 事件绑定 3D 翻转
 */
function bindCardPressEvents() {
  const containers = dom.myCards.querySelectorAll('[data-card-press]');
  containers.forEach(container => {
    const inner = container.querySelector('.card-flip-inner');
    if (!inner || inner.classList.contains('permanent')) return;

    // 移动端触摸事件
    container.addEventListener('touchstart', (e) => {
      e.preventDefault();
      inner.classList.add('flipped');
    }, { passive: false });

    container.addEventListener('touchend', () => {
      inner.classList.remove('flipped');
    });

    container.addEventListener('touchcancel', () => {
      inner.classList.remove('flipped');
    });

    // PC 端鼠标事件
    container.addEventListener('mousedown', () => {
      inner.classList.add('flipped');
    });

    container.addEventListener('mouseup', () => {
      inner.classList.remove('flipped');
    });

    container.addEventListener('mouseleave', () => {
      inner.classList.remove('flipped');
    });
  });
}

function renderCardHTML(card) {
  const suitSymbols = { 0: '♠', 1: '♥', 2: '♣', 3: '♦' };
  const suitNames = { 0: 'spade', 1: 'heart', 2: 'club', 3: 'diamond' };
  const isRed = card.suit === 1 || card.suit === 3;
  const rankNames = ['', '', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
  return `
    <div class="card card-front ${suitNames[card.suit]} ${isRed ? 'red' : ''}">
      <span class="card-rank">${rankNames[card.rank]}</span>
      <span class="card-suit">${suitSymbols[card.suit]}</span>
    </div>`;
}

function renderOpponentsFromState(room) {
  if (!room || !room.gameState) return;

  const gs = room.gameState;
  const mySid = state.socketId;
  const opponents = gs.playerOrder.filter(sid => sid !== mySid);

  dom.opponentsArea.innerHTML = opponents.map(oid => {
    const player = room.players[oid];
    const ps = gs.playerStates[oid];
    if (!player || !ps) return '';

    const isCurrentTurn = state.currentTurnSocketId === oid;
    const isFolded = ps.isFolded;
    const isLooked = ps.isLooked;
    const isDealer = state.dealerSocketId === oid;

    return `
      <div class="opponent-card ${isCurrentTurn ? 'current-turn' : ''} ${isFolded ? 'folded' : ''} ${isDealer ? 'dealer' : ''}">
        ${isDealer ? '<div class="dealer-badge">庄</div>' : ''}
        ${isFolded ? `
          <div class="opp-card-mini" style="opacity:0.3">
            <div class="mini-card back"></div><div class="mini-card back"></div><div class="mini-card back"></div>
          </div>
        ` : !isLooked ? `
          <div class="opp-card-mini">
            <div class="mini-card back"></div><div class="mini-card back"></div><div class="mini-card back"></div>
          </div>
          <div class="opp-card-eyes">👀</div>
        ` : `
          <div class="opp-card-mini">
            <div class="mini-card back"></div><div class="mini-card back"></div><div class="mini-card back"></div>
          </div>
          <div class="opponent-badge">已看</div>
        `}
        <div class="opponent-name">
          <span class="status-dot ${isFolded ? 'dot-folded' : (ps.isDisconnected ? 'dot-disconnected' : 'dot-alive')}"></span>
          ${escapeHtml(player.nickname)}
          ${isDealer ? ' <span style="color:var(--neon-orange);font-size:10px;">庄</span>' : ''}
        </div>
        ${isCurrentTurn && isDealer ? '<div class="opponent-status" style="color:var(--neon-orange);">庄家回合</div>' : ''}
        <div class="opponent-bet">投注: ${ps.totalBet}</div>
        ${ps.isDisconnected && !isFolded ? '<div class="opponent-status">已掉线</div>' : ''}
        ${isFolded && ps.isDisconnected ? '<div class="opponent-status" style="color:var(--neon-red);">已离线弃牌</div>' : ''}
      </div>
    `;
  }).join('');

  dom.gamePot.textContent = calcPot(room);
  if (gs.roundNumber) dom.gameRound.textContent = gs.roundNumber;
}

function updateActionButtons() {
  if (state.gameOver) {
    dom.btnLook.disabled = true;
    dom.btnCall.disabled = true;
    dom.btnRaise.disabled = true;
    dom.btnCompare.disabled = true;
    dom.btnFold.disabled = true;
    dom.actionArea.style.opacity = '0.6';
    dom.actionArea.style.pointerEvents = 'none';
    return;
  }

  // 检查当前玩家是否已被离线弃牌（旁观模式）
  const mySid = state.socketId;
  const gs = state.room && state.room.gameState;
  if (gs && gs.playerStates && gs.playerStates[mySid] && gs.playerStates[mySid].isFolded) {
    dom.btnLook.disabled = true;
    dom.btnCall.disabled = true;
    dom.btnRaise.disabled = true;
    dom.btnCompare.disabled = true;
    dom.btnFold.disabled = true;
    dom.actionArea.style.opacity = '0.5';
    dom.actionArea.style.pointerEvents = 'none';
    // 显示旁观操作栏
    dom.spectatorBar.style.display = 'block';
    dom.spectatorHint.textContent = gs.playerStates[mySid].isDisconnected
      ? '你已离线弃牌，正在旁观本局'
      : '你已弃牌，正在旁观本局';
    if (!dom.myHandInfo.textContent) {
      dom.myHandInfo.textContent = '已离线弃牌 · 旁观模式';
    }
    return;
  }

  // 隐藏旁观操作栏
  dom.spectatorBar.style.display = 'none';

  const canAct = state.isMyTurn;
  dom.btnLook.disabled = !canAct || state.hasLooked;
  dom.btnLook.textContent = state.hasLooked ? '已看牌' : '看牌';

  // 计算跟注金额：闷牌=上家投注额，看牌=上家投注额×2
  const currentBetLevel = (state.room && state.room.gameState)
    ? (state.room.gameState.currentBetLevel || state.room.baseAnte || 10)
    : 10;
  const callAmount = state.hasLooked ? currentBetLevel * 2 : currentBetLevel;
  dom.btnCall.disabled = !canAct;
  dom.btnCall.textContent = `跟注 ${callAmount}`;

  dom.btnRaise.disabled = !canAct;
  dom.btnCompare.disabled = !canAct;
  dom.btnFold.disabled = !canAct;

  dom.actionArea.style.opacity = canAct ? '1' : '0.6';
  dom.actionArea.style.pointerEvents = canAct ? 'auto' : 'none';

  // 庄家回合提示
  if (canAct && state.dealerSocketId === state.socketId) {
    dom.myHandInfo.textContent = '庄家回合 · 请操作';
    dom.myHandInfo.style.color = 'var(--neon-orange)';
  } else if (canAct) {
    dom.myHandInfo.textContent = '轮到你了 · 请操作';
    dom.myHandInfo.style.color = 'var(--neon-cyan)';
  } else if (!canAct && !state.gameOver) {
    dom.myHandInfo.textContent = '等待其他玩家操作...';
    dom.myHandInfo.style.color = 'var(--neon-cyan)';
  }
}

function updateGameFromRoomState(room) {
  if (!room || !room.gameState) return;
  state.room = room;
  const gs = room.gameState;
  state.currentTurnSocketId = gs.playerOrder[gs.currentPlayerIndex];
  state.isMyTurn = (state.currentTurnSocketId === state.socketId);
  state.gameOver = (room.status === 'waiting' || room.status === 'settlement');
  state.dealerSocketId = gs.dealerSocketId || room.dealerSocketId || '';

  dom.gamePot.textContent = calcPot(room);
  if (gs.roundNumber) dom.gameRound.textContent = gs.roundNumber;
  renderOpponentsFromState(room);
  updateActionButtons();
  dom.dealerIndicator.style.display = (state.dealerSocketId === state.socketId) ? 'block' : 'none';

  if (state.hasLooked && state.myCards) {
    renderMyCards(true);
  }
}

// ==================== 游戏操作 ====================

function handleRaise() {
  const room = state.room;
  const baseAnte = room ? room.baseAnte : 10;
  const min = baseAnte * 2;
  const max = Math.min(baseAnte * 5, baseAnte * 50); // 上限底注×50
  const options = [min, Math.floor((min + max) / 2), max];

  dom.raiseOptions.innerHTML = options.map(amt =>
    `<button class="raise-option" data-amount="${amt}">${amt}</button>`
  ).join('');

  dom.raiseModal.classList.add('show');

  dom.raiseOptions.querySelectorAll('.raise-option').forEach(btn => {
    btn.onclick = () => {
      const amount = parseInt(btn.dataset.amount);
      dom.raiseModal.classList.remove('show');
      emitAction('jia-zhu', { amount });
    };
  });
}

function handleCompare() {
  const room = state.room;
  if (!room || !room.gameState) return;

  const gs = room.gameState;
  const targets = gs.activePlayerIds.filter(sid => sid !== state.socketId);

  if (targets.length === 0) return showToast('没有可以比牌的对手', 'error');

  dom.compareOptions.innerHTML = targets.map(sid => {
    const player = room.players[sid];
    return `<button class="compare-option" data-target="${sid}">${escapeHtml(player ? player.nickname : '未知')}</button>`;
  }).join('');

  dom.compareModal.classList.add('show');

  dom.compareOptions.querySelectorAll('.compare-option').forEach(btn => {
    btn.onclick = () => {
      const targetSocketId = btn.dataset.target;
      dom.compareModal.classList.remove('show');
      emitAction('kai-pai', { targetSocketId });
    };
  });
}

// ==================== 游戏结束 ====================

function showGameOverModal(data) {
  let html = '';
  if (data.winnerId) {
    const isMe = data.winnerId === state.socketId;
    dom.gameOverTitle.textContent = isMe ? '你赢了！' : `${data.winnerName} 获胜！`;
    dom.gameOverTitle.style.color = isMe ? '#ffd700' : '#e8e8e8';
    html += `<p style="font-size:22px;color:#ffd700;margin-bottom:12px;">奖池: ${data.pot} 筹码</p>`;

    if (data.winnerCards) {
      html += `<p>赢家手牌:</p><div class="cards-row">${data.winnerCards.map(c => `<span class="mini-card-front">${c}</span>`).join('')}</div>`;
      if (data.winnerHand) html += `<p style="color:#ffd700;">${data.winnerHand.name}</p>`;
    }
    if (data.loserCards && data.loserId) {
      html += `<p style="margin-top:12px;">${getPlayerName(data.loserId)} 的手牌:</p><div class="cards-row">${data.loserCards.map(c => `<span class="mini-card-front">${c}</span>`).join('')}</div>`;
      if (data.loserHand) html += `<p>${data.loserHand.name}</p>`;
    }
    if (data.forceCompare && data.allPlayersCards) {
      html += '<p style="margin-top:12px;color:#f39c12;">达到最大轮数，强制比牌</p>';
      Object.keys(data.allPlayersCards).forEach(sid => {
        const info = data.allPlayersCards[sid];
        html += `<p>${info.nickname}: ${info.hand ? info.hand.name : '?'}</p>`;
      });
    }
  } else {
    dom.gameOverTitle.textContent = '游戏结束';
    dom.gameOverTitle.style.color = '#e8e8e8';
    html += '<p>本局无效</p>';
  }

  dom.gameOverDetail.innerHTML = html;
  dom.gameOverModal.classList.add('show');

  // 赢家卡牌呼吸发光效果
  if (data.winnerId === state.socketId) {
    dom.myCards.querySelectorAll('.card-flip-container').forEach(el => el.classList.add('winner-glow'));
  }

  state.myCards = null;
  state.hasLooked = false;
  state.isMyTurn = false;
  dom.dealerIndicator.style.display = 'none';
  renderMyCards(false);
}

// ==================== 工具函数 ====================

function getNickname() {
  const name = dom.nicknameInput.value.trim();
  if (!name) { showToast('请输入昵称', 'error'); return null; }
  localStorage.setItem('zjh_nickname', name);
  return name;
}

function getPlayerName(socketId) {
  if (socketId === state.socketId) return '你';
  if (state.room && state.room.players && state.room.players[socketId]) {
    return state.room.players[socketId].nickname;
  }
  return '未知玩家';
}

function saveReconnectInfo() {
  localStorage.setItem('zjh_reconnect', JSON.stringify({
    roomId: state.currentRoomId,
    oldSocketId: state.socketId,
    nickname: state.nickname
  }));
}

function leaveAndGoHome() {
  if (state.currentRoomId) {
    state.socket.emit('leave-room', { roomId: state.currentRoomId }, () => {});
  }
  state.currentRoomId = '';
  state.room = null;
  state.myCards = null;
  state.hasLooked = false;
  state.isMyTurn = false;
  state.gameOver = false;
  state.dealerSocketId = '';
  approvalQueue = [];
  currentApproval = null;
  dom.approvalModal.classList.remove('show');
  dom.dealerIndicator.style.display = 'none';
  localStorage.removeItem('zjh_reconnect');
  showPage('home');
  refreshRoomList();
}

// 旁观者点击「返回房间」→ 回到房间等待大厅
function goBackToRoom() {
  state.socket.emit('spectator-back', { roomId: state.currentRoomId });
  state.myCards = null;
  state.hasLooked = false;
  state.isMyTurn = false;
  state.gameOver = false;
  state.room = null;
  dom.spectatorBar.style.display = 'none';
  dom.dealerIndicator.style.display = 'none';
  showPage('room');
  state.socket.emit('get-room-state', { roomId: state.currentRoomId }, (res) => {
    if (res.success) {
      state.room = res.room;
      state.dealerSocketId = res.room.dealerSocketId || '';
      renderRoomPlayers(res.room);
      renderRoomSettings(res.room);
      updateStartButton(res.room);
    }
  });
}

// 旁观者点击「退出房间」→ 离开房间返回首页
function leaveRoomFromSpectator() {
  state.socket.emit('spectator-leave', { roomId: state.currentRoomId });
  state.socket.emit('leave-room', { roomId: state.currentRoomId }, () => {});
  state.currentRoomId = '';
  state.room = null;
  state.myCards = null;
  state.hasLooked = false;
  state.isMyTurn = false;
  state.gameOver = false;
  state.dealerSocketId = '';
  dom.spectatorBar.style.display = 'none';
  dom.dealerIndicator.style.display = 'none';
  localStorage.removeItem('zjh_reconnect');
  showPage('home');
  refreshRoomList();
}

function showToast(message, type) {
  dom.toast.textContent = message;
  dom.toast.className = 'toast ' + type + ' show';
  clearTimeout(dom.toast._timeout);
  dom.toast._timeout = setTimeout(() => dom.toast.classList.remove('show'), 2000);
}

// ==================== 入房审批弹窗 ====================

let approvalQueue = [];  // 待审批队列: [{ applicantSocketId, nickname, roomId }]
let currentApproval = null;

function showApprovalModal(data) {
  const entry = {
    applicantSocketId: data.applicantSocketId,
    nickname: data.nickname,
    roomId: data.roomId || state.currentRoomId
  };

  // 同一申请人已在队列中 → 覆盖更新
  const existIdx = approvalQueue.findIndex(r => r.applicantSocketId === data.applicantSocketId);
  if (existIdx !== -1) {
    approvalQueue[existIdx] = entry;
    updateApprovalCount();
    return;
  }

  // 与当前显示的是同一人 → 刷新昵称
  if (currentApproval && currentApproval.applicantSocketId === data.applicantSocketId) {
    currentApproval = entry;
    dom.approvalNickname.textContent = entry.nickname;
    updateApprovalCount();
    return;
  }

  approvalQueue.push(entry);

  // 当前没有弹窗 → 立即显示
  if (!currentApproval) {
    showNextApproval();
  } else {
    updateApprovalCount();
  }
}

function showNextApproval() {
  if (approvalQueue.length === 0) {
    currentApproval = null;
    dom.approvalModal.classList.remove('show');
    dom.approvalQueueCount.style.display = 'none';
    return;
  }

  currentApproval = approvalQueue.shift();
  dom.approvalNickname.textContent = currentApproval.nickname;
  dom.approvalModal.classList.add('show');
  updateApprovalCount();
}

function updateApprovalCount() {
  const remaining = approvalQueue.length;
  if (remaining > 0) {
    dom.approvalQueueCount.textContent = `（还有 ${remaining} 人等待审批）`;
    dom.approvalQueueCount.style.display = 'block';
  } else {
    dom.approvalQueueCount.style.display = 'none';
  }
}

function handleApprove() {
  if (!currentApproval) return;
  state.socket.emit('approve-join', {
    roomId: currentApproval.roomId,
    applicantSocketId: currentApproval.applicantSocketId
  }, (res) => {
    if (res.error) showToast(res.error, 'error');
  });
  showNextApproval();
}

function handleReject() {
  if (!currentApproval) return;
  state.socket.emit('reject-join', {
    roomId: currentApproval.roomId,
    applicantSocketId: currentApproval.applicantSocketId
  }, (res) => {
    if (res.error) showToast(res.error, 'error');
  });
  showNextApproval();
}

function copyToClipboard(text) {
  if (navigator.clipboard) {
    navigator.clipboard.writeText(text).catch(() => {});
  } else {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
  }
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

// ==================== 启动 ====================

document.addEventListener('DOMContentLoaded', init);
