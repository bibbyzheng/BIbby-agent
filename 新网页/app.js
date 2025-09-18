(() => {
    const state = {
        bots: [],
        activeBotIds: new Set(),
        messages: [],
        attachmentQueue: [],
        timers: new Set(),
        discussionInProgress: false,
        llm: {
            ready: false,
            endpoint: "",
            model: ""
        }
    };

    const dom = {
        botForm: document.getElementById("botForm"),
        botGallery: document.getElementById("botGallery"),
        botCardTemplate: document.getElementById("botCardTemplate"),
        botCountBadge: document.getElementById("botCountBadge"),
        resetWorkspaceBtn: document.getElementById("resetWorkspaceBtn"),
        activeParticipants: document.getElementById("activeParticipants"),
        chatTimeline: document.getElementById("chatTimeline"),
        messageForm: document.getElementById("messageForm"),
        messageInput: document.getElementById("messageInput"),
        botDiscussionBtn: document.getElementById("botDiscussionBtn"),
        attachmentInput: document.getElementById("attachmentInput"),
        attachmentPreview: document.getElementById("attachmentPreview"),
        messageTemplate: document.getElementById("messageTemplate")
    };

    const randomPick = (list) => list[Math.floor(Math.random() * list.length)];

    const truncate = (text, max = 48) => {
        if (!text) return "";
        return text.length <= max ? text : `${text.slice(0, max)}…`;
    };

    const formatTime = (date) => date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

    const delay = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms));

    const createBot = ({ name, persona, reference, color, autoReply }) => ({
        id: `bot-${Date.now()}-${Math.random().toString(16).slice(2)}`,
        name,
        persona,
        reference,
        color,
        autoReply,
        createdAt: new Date()
    });

    const getActiveBots = () => state.bots.filter((bot) => state.activeBotIds.has(bot.id));

    const getCleanConversation = () => state.messages.filter((message) => !message.isPlaceholder);

    const buildHistory = (messages, limit = 20) =>
        messages
            .slice(-limit)
            .map((message) => ({
                id: message.id,
                role:
                    message.authorType === "user"
                        ? "user"
                        : message.authorType === "bot"
                        ? "assistant"
                        : "system",
                name: message.authorLabel,
                content: message.content,
                timestamp: message.timestamp,
                botId: message.authorId
            }));

    const buildSystemPrompt = (bot) => {
        const lines = [
            `你是名为「${bot.name}」的协作机器人，负责与其他角色配合完成任务。`,
            `人设与能力设定：${bot.persona}`
        ];
        if (bot.reference) {
            lines.push(`可参考的资料或语气来源：${bot.reference}`);
        }
        lines.push("请用自然、结构化的中文回答，语气亲切但专业，侧重分析与协作。");
        return lines.join("\n");
    };

    const resetAttachmentQueue = ({ keepFiles = false } = {}) => {
        if (!keepFiles) {
            state.attachmentQueue.forEach((item) => URL.revokeObjectURL(item.url));
        }
        state.attachmentQueue = [];
        dom.attachmentPreview.hidden = true;
        dom.attachmentPreview.innerHTML = "";
        dom.attachmentInput.value = "";
    };

    const renderAttachmentPreview = () => {
        dom.attachmentPreview.innerHTML = "";
        if (!state.attachmentQueue.length) {
            dom.attachmentPreview.hidden = true;
            return;
        }

        state.attachmentQueue.forEach((attachment) => {
            const tag = document.createElement("span");
            tag.className = "attachment-tag";
            tag.dataset.attachmentId = attachment.id;
            tag.textContent = truncate(attachment.file.name, 36);

            const removeBtn = document.createElement("button");
            removeBtn.type = "button";
            removeBtn.className = "remove-attachment";
            removeBtn.title = "移除附件";
            removeBtn.textContent = "✕";
            removeBtn.addEventListener("click", () => removeAttachmentFromQueue(attachment.id));

            tag.appendChild(removeBtn);
            dom.attachmentPreview.appendChild(tag);
        });

        dom.attachmentPreview.hidden = false;
    };

    const removeAttachmentFromQueue = (id) => {
        const attachment = state.attachmentQueue.find((item) => item.id === id);
        if (attachment) URL.revokeObjectURL(attachment.url);
        state.attachmentQueue = state.attachmentQueue.filter((item) => item.id !== id);
        renderAttachmentPreview();
    };

    const renderBotGallery = () => {
        dom.botGallery.innerHTML = "";
        if (!state.bots.length) {
            const placeholder = document.createElement("p");
            placeholder.className = "empty-text";
            placeholder.textContent = "还没有机器人，先在左侧创建一个。";
            dom.botGallery.appendChild(placeholder);
            return;
        }

        state.bots.forEach((bot) => {
            const card = dom.botCardTemplate.content.firstElementChild.cloneNode(true);
            card.dataset.botId = bot.id;

            const avatar = card.querySelector(".bot-card__avatar");
            avatar.style.background = bot.color;

            const title = card.querySelector(".bot-card__title");
            title.textContent = bot.name;

            const meta = card.querySelector(".bot-card__meta");
            const metaBits = [];
            metaBits.push(bot.autoReply ? "自动回复" : "手动回复");
            if (bot.reference) metaBits.push("参考链接");
            metaBits.push(state.llm.ready ? "大模型驱动" : "示例逻辑");
            meta.textContent = metaBits.join(" · ");

            const persona = card.querySelector(".bot-card__persona");
            persona.textContent = truncate(bot.persona, 140) || "暂无提示词";

            const toggleBtn = card.querySelector("[data-role='toggle']");
            const removeBtn = card.querySelector("[data-role='remove']");

            const isActive = state.activeBotIds.has(bot.id);
            card.classList.toggle("is-active", isActive);
            toggleBtn.textContent = isActive ? "移出聊天室" : "加入聊天室";
            toggleBtn.classList.toggle("primary", !isActive);
            toggleBtn.classList.toggle("secondary", isActive);

            toggleBtn.addEventListener("click", (event) => {
                event.stopPropagation();
                toggleBotActive(bot.id);
            });

            removeBtn.addEventListener("click", (event) => {
                event.stopPropagation();
                removeBot(bot.id);
            });

            card.addEventListener("keydown", (event) => {
                if (event.key === " " || event.key === "Enter") {
                    event.preventDefault();
                    toggleBotActive(bot.id);
                }
            });

            dom.botGallery.appendChild(card);
        });
    };

    const updateBotBadge = () => {
        dom.botCountBadge.textContent = `机器人: ${state.bots.length}`;
    };

    const updateParticipantsLabel = () => {
        const activeBots = getActiveBots();
        if (!activeBots.length) {
            dom.activeParticipants.textContent = "参与者：仅用户";
            return;
        }
        const names = activeBots.map((bot) => bot.name).join("、");
        dom.activeParticipants.textContent = `参与者：你、${names}`;
    };

    const toggleBotActive = (botId) => {
        if (state.activeBotIds.has(botId)) {
            state.activeBotIds.delete(botId);
        } else {
            state.activeBotIds.add(botId);
        }
        renderBotGallery();
        updateParticipantsLabel();
    };

    const removeBot = (botId) => {
        state.bots = state.bots.filter((bot) => bot.id !== botId);
        state.activeBotIds.delete(botId);
        renderBotGallery();
        updateBotBadge();
        updateParticipantsLabel();
    };

    const addMessage = (message) => {
        state.messages.push(message);
        appendMessageToTimeline(message);
    };

    const appendMessageToTimeline = (message) => {
        const element = dom.messageTemplate.content.firstElementChild.cloneNode(true);
        element.dataset.messageId = message.id;
        if (message.authorType) element.classList.add(message.authorType);
        if (message.status === "pending") element.classList.add("pending");
        if (message.status === "error") element.classList.add("error");

        message.element = element;
        updateMessageView(message);
        dom.chatTimeline.appendChild(element);
        dom.chatTimeline.scrollTop = dom.chatTimeline.scrollHeight;
    };

    const updateMessageView = (message) => {
        if (!message.element) return;
        const element = message.element;
        element.classList.toggle("pending", message.status === "pending");
        element.classList.toggle("error", message.status === "error");

        const authorEl = element.querySelector(".message__author");
        const timeEl = element.querySelector(".message__time");
        const contentEl = element.querySelector(".message__content");
        const attachmentsEl = element.querySelector(".message__attachments");

        if (authorEl) authorEl.textContent = message.authorLabel;
        if (timeEl) timeEl.textContent = formatTime(message.timestamp);
        if (contentEl) contentEl.textContent = message.content;
        if (attachmentsEl) renderMessageAttachments(attachmentsEl, message);
    };

    const renderMessageAttachments = (container, message) => {
        container.innerHTML = "";
        if (!message.attachments || !message.attachments.length) return;

        message.attachments.forEach((attachment) => {
            if (attachment.isImage) {
                const img = document.createElement("img");
                img.src = attachment.url;
                img.alt = attachment.file.name;
                img.className = "message-img-thumb";
                container.appendChild(img);
                return;
            }

            const link = document.createElement("a");
            link.className = "attachment-tag";
            link.href = attachment.url;
            link.target = "_blank";
            link.rel = "noopener";
            link.textContent = attachment.file.name;
            container.appendChild(link);
        });
    };

    const generateScriptedReply = (bot, context) => {
        const { userMessage, attachmentsMeta, history } = context;
        const personaSnippet = truncate(bot.persona, 60) || "通用协作";
        const intro = `你好，我是${bot.name}，负责${personaSnippet}。`;

        const focusLine = userMessage
            ? `我理解你提问的核心在：「${truncate(userMessage, 42)}」。`
            : "虽然你没有输入问题，我先梳理一个行动建议。";

        const attachmentLine = attachmentsMeta.length
            ? `我会同步查看你附上的资料：${attachmentsMeta.map((item) => item.name).join("、")}。`
            : "目前没有附件信息，我会结合既有上下文作答。";

        const historyHint = history.length
            ? `我参考了最近${Math.min(history.length, 5)}条对话，保持思路连贯。`
            : "这是我们对话的起点，我会从需求拆解开始。";

        const suggestion = randomPick([
            "先列出关键问题，再逐一提出解决方案。",
            "整理假设-验证的备选路径，方便团队快速决策。",
            "结合参考链接提炼语气与结构，让回答贴近目标受众。",
            "给出一个三步行动清单，并备注每一步的产出。"
        ]);

        return [intro, focusLine, attachmentLine, historyHint, suggestion].join("\n\n");
    };

    const generateScriptedCrossTalk = (bot, previousMessage) => {
        const personaHint = truncate(bot.persona, 50) || "协作通才";
        const opener = previousMessage
            ? `回应「${previousMessage.authorLabel}」的观点`
            : "发起一个新的思考角度";
        const hook = previousMessage
            ? `我从刚才的内容「${truncate(previousMessage.content, 46)}」里注意到：`
            : "我想先抛出一个值得深入的问题：";
        const action = randomPick([
            "建议我们画一张信息流向图，明确输入与输出。",
            "可以改从用户旅程再过一遍，看看还有没有漏点。",
            "不妨列出潜在风险，并标注可能的缓解手段。",
            "我们可以构建一个最小可行方案，并约定验证指标。"
        ]);

        return `${opener}。基于我的设定（${personaHint}），${hook}\n${action}`;
    };

    const normalizeAdapterResult = (result) => {
        if (!result) return "";
        if (typeof result === "string") return result.trim();
        if (Array.isArray(result)) {
            return result
                .map((item) => normalizeAdapterResult(item))
                .filter(Boolean)
                .join("\n\n");
        }
        if (typeof result === "object") {
            if (Array.isArray(result.messages)) {
                return result.messages
                    .map((message) => normalizeAdapterResult(message?.content ?? message))
                    .filter(Boolean)
                    .join("\n\n");
            }
            if (result.content) return String(result.content).trim();
            if (result.message) return String(result.message).trim();
            if (result.text) return String(result.text).trim();
        }
        return "";
    };

    const produceBotMessage = async ({ bot, mode, userMessage, attachments, previousMessage, history }) => {
        const attachmentsMeta = (attachments || []).map((attachment) => ({
            name: attachment.file.name,
            type: attachment.file.type,
            size: attachment.file.size
        }));

        const payload = {
            mode,
            bot,
            userMessage,
            previousMessage: previousMessage
                ? { author: previousMessage.authorLabel, content: previousMessage.content }
                : null,
            attachments: attachmentsMeta,
            history,
            systemPrompt: buildSystemPrompt(bot),
            model: state.llm.model || undefined
        };

        const adapter = window.llmAdapter;
        if (adapter && typeof adapter.generate === "function" && adapter.isReady?.()) {
            try {
                const adapterResult = await adapter.generate(payload);
                const content = normalizeAdapterResult(adapterResult);
                if (content) {
                    return { content, usedAdapter: true };
                }
            } catch (error) {
                console.error("LLM 适配器调用失败：", error);
                const fallback = mode === "discussion"
                    ? generateScriptedCrossTalk(bot, previousMessage)
                    : generateScriptedReply(bot, { userMessage, attachmentsMeta, history });
                return { content: fallback, usedAdapter: false, error };
            }
        }

        const fallbackContent = mode === "discussion"
            ? generateScriptedCrossTalk(bot, previousMessage)
            : generateScriptedReply(bot, { userMessage, attachmentsMeta, history });
        return { content: fallbackContent, usedAdapter: false };
    };

    const createPlaceholderMessage = (bot, mode) => {
        const placeholder = {
            id: `msg-${Date.now()}-${Math.random().toString(16).slice(2)}`,
            authorId: bot.id,
            authorLabel: bot.name,
            authorType: "bot",
            content: mode === "discussion" ? "正在组织回复…" : "正在思考…",
            attachments: [],
            timestamp: new Date(),
            status: "pending",
            isPlaceholder: true
        };
        addMessage(placeholder);
        return placeholder;
    };

    const finalizeBotMessage = (message, content, { usedAdapter }) => {
        message.content = content || "(未获取到内容)";
        message.timestamp = new Date();
        message.status = "complete";
        message.isPlaceholder = false;
        message.generatedBy = usedAdapter ? "adapter" : "fallback";
        updateMessageView(message);
    };

    const markMessageError = (message, errorText) => {
        message.content = errorText;
        message.timestamp = new Date();
        message.status = "error";
        message.isPlaceholder = false;
        updateMessageView(message);
    };

    const startBotReply = async (bot, context) => {
        const { mode, userMessage, attachments, previousMessageOverride } = context;
        const conversationSnapshot = getCleanConversation();
        const placeholder = createPlaceholderMessage(bot, mode);
        const history = buildHistory(conversationSnapshot, 24);
        const previousMessage = previousMessageOverride ?? conversationSnapshot.at(-1) ?? null;

        try {
            const result = await produceBotMessage({
                bot,
                mode,
                userMessage,
                attachments,
                previousMessage,
                history
            });
            finalizeBotMessage(placeholder, result.content, { usedAdapter: result.usedAdapter });
            return placeholder;
        } catch (error) {
            console.error("生成机器人回复失败", error);
            markMessageError(placeholder, "生成回复失败，请稍后再试。已回退到示例回复逻辑。");
            return placeholder;
        }
    };

    const scheduleBotReplies = (userMessage) => {
        const activeBots = getActiveBots().filter((bot) => bot.autoReply);
        if (!activeBots.length) return;
        const attachments = userMessage.attachments || [];

        activeBots.forEach((bot, index) => {
            const delayMs = 450 + index * 220;
            const timer = window.setTimeout(() => {
                state.timers.delete(timer);
                void startBotReply(bot, {
                    mode: "reply",
                    userMessage: userMessage.content,
                    attachments
                });
            }, delayMs);
            state.timers.add(timer);
        });
    };

    const initiateBotDiscussion = async () => {
        if (state.discussionInProgress) return;
        const activeBots = getActiveBots();
        if (activeBots.length < 2) {
            createSystemMessage("至少需要两个机器人同时在线才能发起讨论。");
            return;
        }

        state.discussionInProgress = true;
        dom.botDiscussionBtn.textContent = "讨论中…";
        dom.botDiscussionBtn.disabled = true;

        let previousMessage = getCleanConversation().at(-1) || null;

        try {
            for (const [index, bot] of activeBots.entries()) {
                await delay(500 + index * 200);
                const placeholder = await startBotReply(bot, {
                    mode: "discussion",
                    userMessage: previousMessage?.content ?? "",
                    attachments: [],
                    previousMessageOverride: previousMessage
                });
                previousMessage = placeholder;
            }
        } finally {
            state.discussionInProgress = false;
            dom.botDiscussionBtn.textContent = "机器人讨论";
            dom.botDiscussionBtn.disabled = false;
        }
    };

    const createSystemMessage = (content) => {
        const message = {
            id: `msg-${Date.now()}-${Math.random().toString(16).slice(2)}`,
            authorId: "system",
            authorLabel: "系统提示",
            authorType: "bot",
            content,
            attachments: [],
            timestamp: new Date(),
            status: "complete",
            isPlaceholder: false
        };
        addMessage(message);
    };

    const handleBotFormSubmit = (event) => {
        event.preventDefault();
        const formData = new FormData(dom.botForm);
        const name = (formData.get("botName") || "").trim();
        const persona = (formData.get("botPersona") || "").trim();
        const reference = (formData.get("botReference") || "").trim();
        const color = formData.get("botColor") || "#4a8fe7";
        const autoReply = formData.get("botAutoReply") === "on";

        if (!name || !persona) {
            createSystemMessage("请填写机器人名称和提示词。");
            return;
        }

        const bot = createBot({ name, persona, reference, color, autoReply });
        state.bots.push(bot);
        renderBotGallery();
        updateBotBadge();
        dom.botForm.reset();
        dom.botForm.querySelector("#botColor").value = "#4a8fe7";
        updateParticipantsLabel();
    };

    const handleAttachmentSelection = () => {
        const files = Array.from(dom.attachmentInput.files || []);
        files.forEach((file) => {
            const attachment = {
                id: `att-${Date.now()}-${Math.random().toString(16).slice(2)}`,
                file,
                url: URL.createObjectURL(file),
                isImage: file.type.startsWith("image/")
            };
            state.attachmentQueue.push(attachment);
        });
        renderAttachmentPreview();
    };

    const handleMessageSubmit = (event) => {
        event.preventDefault();
        const bodyRaw = dom.messageInput.value.trim();
        if (!bodyRaw && !state.attachmentQueue.length) return;

        const attachments = state.attachmentQueue.map((attachment) => ({
            id: attachment.id,
            file: attachment.file,
            url: attachment.url,
            isImage: attachment.isImage
        }));

        const message = {
            id: `msg-${Date.now()}-${Math.random().toString(16).slice(2)}`,
            authorId: "user",
            authorLabel: "我",
            authorType: "user",
            content: bodyRaw,
            attachments,
            timestamp: new Date(),
            status: "complete",
            isPlaceholder: false
        };

        addMessage(message);
        scheduleBotReplies(message);
        dom.messageInput.value = "";
        resetAttachmentQueue({ keepFiles: true });
    };

    const handleMessageKeydown = (event) => {
        if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
            dom.messageForm.requestSubmit();
        }
    };

    const resetWorkspace = () => {
        const confirmed = window.confirm("确认清空所有机器人与聊天记录？");
        if (!confirmed) return;

        state.timers.forEach((timer) => clearTimeout(timer));
        state.timers.clear();
        state.messages.forEach((message) => {
            (message.attachments || []).forEach((attachment) => URL.revokeObjectURL(attachment.url));
        });
        state.bots = [];
        state.activeBotIds.clear();
        state.messages = [];
        resetAttachmentQueue();
        dom.chatTimeline.innerHTML = "";
        renderBotGallery();
        updateParticipantsLabel();
        updateBotBadge();
        createSystemMessage("工作区已重置，可以重新创建机器人。");
    };

    const syncLLMStatus = () => {
        if (!window.llmAdapter) return;
        if (typeof window.llmAdapter.bootstrap === "function") {
            const status = window.llmAdapter.bootstrap();
            if (status && typeof status === "object") {
                state.llm.ready = Boolean(status.ready);
                state.llm.endpoint = status.endpoint || "";
                state.llm.model = status.model || "";
                return;
            }
        }
        if (typeof window.llmAdapter.isReady === "function" && window.llmAdapter.isReady()) {
            state.llm.ready = true;
        }
    };

    const init = () => {
        syncLLMStatus();

        renderBotGallery();
        updateBotBadge();
        updateParticipantsLabel();

        dom.botForm.addEventListener("submit", handleBotFormSubmit);
        dom.messageForm.addEventListener("submit", handleMessageSubmit);
        dom.messageInput.addEventListener("keydown", handleMessageKeydown);
        dom.botDiscussionBtn.addEventListener("click", () => {
            void initiateBotDiscussion();
        });
        dom.attachmentInput.addEventListener("change", handleAttachmentSelection);
        dom.resetWorkspaceBtn.addEventListener("click", resetWorkspace);

        if (state.llm.ready) {
            createSystemMessage("已连接大模型服务，机器人将生成更自然的回复。");
        }
    };

    window.addEventListener("DOMContentLoaded", init);
})();
