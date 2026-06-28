import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, MessageCircle, Send, Sparkles, X } from 'lucide-react';
import api from '../config/axios';

const initialMessages = [
    {
        sender: 'bot',
        text: 'Xin chào! Mình là trợ lý thời trang của shop. Bạn cần gợi ý sản phẩm, phối đồ hay tìm theo ngân sách?'
    }
];

const Chatbot = () => {
    const [isOpen, setIsOpen] = useState(false);
    const [messages, setMessages] = useState(initialMessages);
    const [inputValue, setInputValue] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState('');
    const messageListRef = useRef(null);
    const inputRef = useRef(null);

    const canSend = useMemo(() => inputValue.trim().length > 0 && !isLoading, [inputValue, isLoading]);

    useEffect(() => {
        if (!messageListRef.current) {
            return;
        }

        messageListRef.current.scrollTop = messageListRef.current.scrollHeight;
    }, [messages, isLoading]);

    useEffect(() => {
        if (isOpen) {
            window.setTimeout(() => inputRef.current?.focus(), 50);
        }
    }, [isOpen]);

    const sendMessage = async () => {
        const trimmedMessage = inputValue.trim();

        if (!trimmedMessage || isLoading) {
            return;
        }

        setMessages(previousMessages => [
            ...previousMessages,
            { sender: 'user', text: trimmedMessage }
        ]);
        setInputValue('');
        setError('');
        setIsLoading(true);

        try {
            const response = await api.post('/api/chat', {
                message: trimmedMessage
            });

            const replyText = response.data?.reply || 'Mình đã nhận được câu hỏi của bạn, nhưng hiện chưa có phản hồi phù hợp.';

            setMessages(previousMessages => [
                ...previousMessages,
                { sender: 'bot', text: replyText }
            ]);
        } catch (requestError) {
            const fallbackMessage = requestError?.response?.data?.error
                || 'Xin lỗi, hiện chatbot đang gặp sự cố kết nối. Bạn vui lòng thử lại sau ít phút nhé.';

            setError(fallbackMessage);
            setMessages(previousMessages => [
                ...previousMessages,
                { sender: 'bot', text: fallbackMessage }
            ]);
        } finally {
            setIsLoading(false);
        }
    };

    const handleKeyDown = (event) => {
        if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            sendMessage();
        }
    };

    return (
        <div className="fixed bottom-6 right-6 z-50 flex flex-col items-end gap-3 pointer-events-none">
            {isOpen && (
                <section className="pointer-events-auto w-[calc(100vw-2rem)] max-w-[380px] h-[500px] max-h-[calc(100vh-7rem)] flex flex-col overflow-hidden rounded-xl border border-gray-200 bg-white shadow-2xl animate-[fadeIn_180ms_ease-out] sm:w-[380px]">
                    <header className="flex items-center justify-between gap-4 border-b border-gray-200 bg-white px-5 py-5 text-black flex-shrink-0">
                        <div className="min-w-0 flex flex-col justify-center">
                            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-gray-500 mb-1">
                                <Sparkles className="h-4 w-4" />
                                Trợ lý thời trang
                            </div>
                            <h2 className="mt-1 text-base font-semibold leading-tight">Hỗ trợ 24/7</h2>
                            <p className="mt-2 flex items-center gap-2 text-xs text-gray-500">
                                <span className={`h-2 w-2 rounded-full ${isLoading ? 'bg-black animate-pulse' : 'bg-green-500'}`} />
                                {isLoading ? 'Bot đang trả lời...' : 'Đang online'}
                            </p>
                        </div>

                        <button
                            type="button"
                            onClick={() => setIsOpen(false)}
                            className="rounded-full p-2 text-gray-500 transition hover:bg-gray-100 hover:text-black self-start mt-1"
                            aria-label="Đóng khung chat"
                        >
                            <X className="h-5 w-5" />
                        </button>
                    </header>

                    <div ref={messageListRef} className="flex flex-1 flex-col gap-4 overflow-y-auto bg-white px-5 py-5">
                        {messages.map((message, index) => (
                            <div
                                key={`${message.sender}-${index}-${message.text.slice(0, 12)}`}
                                className={`flex ${message.sender === 'user' ? 'justify-end' : 'justify-start'}`}
                            >
                                <div
                                    className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-6 shadow-sm ${
                                        message.sender === 'user'
                                            ? 'bg-black text-white rounded-br-sm'
                                            : 'border border-gray-200 bg-gray-50 text-black rounded-bl-sm'
                                    }`}
                                >
                                    {message.text}
                                </div>
                            </div>
                        ))}

                        {isLoading && (
                            <div className="flex justify-start">
                                <div className="rounded-2xl rounded-bl-sm border border-gray-200 bg-gray-50 px-4 py-3 text-sm text-gray-500 shadow-sm">
                                    <span className="flex items-center gap-2">
                                        <Loader2 className="h-4 w-4 animate-spin text-black" />
                                        Bot đang trả lời...
                                    </span>
                                </div>
                            </div>
                        )}

                        {error && (
                            <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-600">
                                {error}
                            </div>
                        )}
                    </div>

                    <div className="border-t border-gray-200 bg-white p-4 flex-shrink-0">
                        <div className="flex items-center gap-3 rounded-xl border border-gray-300 bg-white px-4 py-2 shadow-sm focus-within:border-black focus-within:ring-1 focus-within:ring-black transition-all">
                            <input
                                ref={inputRef}
                                type="text"
                                value={inputValue}
                                onChange={event => setInputValue(event.target.value)}
                                onKeyDown={handleKeyDown}
                                placeholder="Nhắn cho trợ lý..."
                                className="min-w-0 flex-1 bg-transparent py-2 text-sm text-black outline-none placeholder:text-gray-400"
                            />
                            <button
                                type="button"
                                onClick={sendMessage}
                                disabled={!canSend}
                                className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-black text-white shadow-sm transition hover:bg-gray-800 disabled:cursor-not-allowed disabled:opacity-50 flex-shrink-0"
                            >
                                <Send className="h-4 w-4" />
                            </button>
                        </div>
                    </div>
                </section>
            )}

            <button
                type="button"
                onClick={() => setIsOpen(previousState => !previousState)}
                className="pointer-events-auto flex h-14 w-14 items-center justify-center rounded-full bg-black text-white shadow-xl transition hover:scale-105 hover:bg-gray-800 focus:outline-none focus:ring-4 focus:ring-gray-200"
                aria-label={isOpen ? 'Thu gọn chat' : 'Mở chat'}
            >
                {isOpen ? <X className="h-6 w-6" /> : <MessageCircle className="h-6 w-6" />}
            </button>
        </div>
    );
};

export default Chatbot;