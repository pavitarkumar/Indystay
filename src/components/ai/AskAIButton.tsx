'use client';

import React from 'react';
import { Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface AskAIButtonProps {
  prompt?: string;
  label?: string;
}

export function AskAIButton({ prompt, label = 'Ask AI Concierge' }: AskAIButtonProps) {
  const handleClick = () => {
    window.dispatchEvent(
      new CustomEvent('indistay:open-ai-assistant', {
        detail: prompt ? { prompt } : undefined,
      })
    );
  };

  return (
    <Button type="button" variant="primary" size="sm" onClick={handleClick}>
      <Sparkles className="w-3.5 h-3.5 mr-1.5" />
      {label}
    </Button>
  );
}
