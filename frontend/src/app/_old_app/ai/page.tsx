'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import AIAssistant from '@/components/ai/aiassistant';

export default function AiPage() {
  const router = useRouter();
  useEffect(() => { document.title = 'AI Assistant – Valex'; }, []);
  return <AIAssistant onBack={() => router.push('/app/board')} />;
}
