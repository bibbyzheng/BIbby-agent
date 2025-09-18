(() => {
    const DEFAULT_ENDPOINT = "https://api.openai.com/v1/chat/completions";
    const DEFAULT_MODEL = "gpt-4o-mini";
    const API_KEY = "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";

    const adapterState = {
        endpoint: DEFAULT_ENDPOINT,
        apiKey: API_KEY,
        model: DEFAULT_MODEL,
        ready: Boolean(API_KEY)
    };

    const toTrimmed = (value) => (typeof value === "string" ? value.trim() : "");

    const mapHistoryToMessages = (history = []) =>
        history.map((item) => ({
            role: item.role,
            content: item.content,
            name: item.name ? item.name.slice(0, 40) : undefined
        }));

    const buildUserInstruction = (payload) => {
        const segments = [];
        if (payload.mode === "discussion" && payload.previousMessage) {
            segments.push(`上一位机器人（${payload.previousMessage.author}）的观点：\n${payload.previousMessage.content}`);
        }
        if (payload.attachments && payload.attachments.length) {
            const attachmentLines = payload.attachments
                .map((attachment, index) => `${index + 1}. ${attachment.name || "未命名附件"}`)
                .join("\n");
            segments.push(`以下是用户上传的附件名称，可作为参考：\n${attachmentLines}\n（若需要解析附件内容请由服务端处理，此处仅传递文件名）`);
        }
        if (payload.mode === "reply" && payload.userMessage) {
            segments.push(`请围绕用户刚才的问题进行解答：\n${payload.userMessage}`);
        } else {
            segments.push("请在现有讨论基础上补充新的思考，保持协作、补充式语气。");
        }
        segments.push("务必输出自然、结构化的中文回答，可使用条列或段落来增强可读性。");
        return segments.join("\n\n");
    };

    const adapter = {
        configure(options = {}) {
            const endpoint = toTrimmed(options.endpoint);
            const apiKey = toTrimmed(options.apiKey);
            const model = toTrimmed(options.model);

            if (endpoint) adapterState.endpoint = endpoint;
            if (apiKey) adapterState.apiKey = apiKey;
            if (model) adapterState.model = model;
            adapterState.ready = Boolean(adapterState.apiKey && adapterState.endpoint);
        },
        isReady() {
            return adapterState.ready;
        },
        bootstrap() {
            return {
                ready: adapterState.ready,
                endpoint: adapterState.endpoint,
                model: adapterState.model
            };
        },
        async generate(payload) {
            if (!adapterState.ready || !adapterState.endpoint || !adapterState.apiKey) {
                return null;
            }

            const messages = [];
            if (payload.systemPrompt) {
                messages.push({ role: "system", content: payload.systemPrompt });
            }
            messages.push(...mapHistoryToMessages(payload.history));
            messages.push({ role: "user", content: buildUserInstruction(payload) });

            const requestBody = {
                model: adapterState.model || payload.model || DEFAULT_MODEL,
                messages,
                temperature: 0.7,
                presence_penalty: 0.2,
                frequency_penalty: 0.1
            };

            const headers = {
                "Content-Type": "application/json",
                Authorization: `Bearer ${adapterState.apiKey}`,
                "OpenAI-Beta": "assistants=v2"
            };

            const response = await fetch(adapterState.endpoint, {
                method: "POST",
                headers,
                body: JSON.stringify(requestBody)
            });

            if (!response.ok) {
                const errorText = await response.text();
                throw new Error(`LLM 接口返回 ${response.status}: ${errorText}`);
            }

            const data = await response.json().catch(() => ({}));
            if (data == null) return null;
            if (Array.isArray(data.choices) && data.choices[0]?.message?.content) {
                return data.choices[0].message.content;
            }
            if (data.message?.content) return data.message.content;
            if (data.output) return data.output;
            if (data.content) return data.content;
            return data;
        }
    };

    window.llmAdapter = adapter;
})();
