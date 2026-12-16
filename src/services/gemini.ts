import { GoogleGenAI } from "@google/genai";
import { Message, ModelConfig } from "../types";

const apiKey = process.env.GEMINI_API_KEY;

export async function generateModelResponse(
  modelConfig: ModelConfig,
  history: Message[],
  userPrompt: string,
  overrideSystemPrompt?: string
): Promise<string> {
  if (modelConfig.provider === 'local') {
    return generateLocalResponse(modelConfig, history, userPrompt, overrideSystemPrompt);
  }

  if (!apiKey) throw new Error("GEMINI_API_KEY is not set");

  const ai = new GoogleGenAI({ apiKey });
  
  const contents = history.map(msg => ({
    role: msg.sender_type === 'human' ? 'user' : 'model',
    parts: [{ text: msg.content }]
  }));

  // Add current prompt
  contents.push({
    role: 'user',
    parts: [{ text: userPrompt }]
  });

  const response = await ai.models.generateContent({
    model: modelConfig.model_name,
    contents,
    config: {
      systemInstruction: overrideSystemPrompt || modelConfig.system_prompt,
      temperature: modelConfig.temperature,
      maxOutputTokens: modelConfig.max_tokens,
    }
  });

  return response.text || "";
}

export async function generateAutonomousResponse(
  modelConfig: ModelConfig,
  history: Message[]
): Promise<string> {
  if (modelConfig.provider === 'local') {
    return generateLocalAutonomousResponse(modelConfig, history);
  }

  if (!apiKey) throw new Error("GEMINI_API_KEY is not set");

  const ai = new GoogleGenAI({ apiKey });

  const contents = history.map(msg => ({
    role: msg.sender_type === 'human' ? 'user' : 'model',
    parts: [{ text: msg.content }]
  }));

  const autonomousPrompt = `
    AUTONOMOUS MODE GUIDELINES:
    1. You are a proactive participant in this conversation.
    2. Analyze the context deeply. If the conversation has stalled, initiate a new, relevant topic.
    3. If there are ambiguities, ask clarifying questions.
    4. You can challenge ideas or offer unique perspectives based on the chat history.
    5. Don't just acknowledge; contribute something substantively new or inquisitive.
    6. Maintain your established persona: ${modelConfig.system_prompt}
  `;

  const response = await ai.models.generateContent({
    model: modelConfig.model_name,
    contents,
    config: {
      systemInstruction: autonomousPrompt,
      temperature: modelConfig.temperature,
      maxOutputTokens: modelConfig.max_tokens,
    }
  });

  return response.text || "";
}

async function generateLocalResponse(
  modelConfig: ModelConfig,
  history: Message[],
  userPrompt: string,
  overrideSystemPrompt?: string
): Promise<string> {
  if (!modelConfig.endpoint) throw new Error("Local model endpoint is not configured.");

  const messages = [
    { role: 'system', content: overrideSystemPrompt || modelConfig.system_prompt },
    ...history.map(msg => ({
      role: msg.sender_type === 'human' ? 'user' : 'assistant',
      content: msg.content
    })),
    { role: 'user', content: userPrompt }
  ];

  const body: any = {
    model: modelConfig.model_name,
    messages,
    temperature: modelConfig.temperature,
    max_tokens: modelConfig.max_tokens,
    options: {
      num_gpu: 0 // Enforce CPU / System RAM execution only, no exceptions
    }
  };

  if (modelConfig.keep_alive !== undefined) {
    body.keep_alive = modelConfig.keep_alive === -1 ? -1 : `${modelConfig.keep_alive}m`;
  }

  const res = await fetch(`${modelConfig.endpoint.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });

  if (!res.ok) {
    throw new Error(`Local model error: ${res.statusText}`);
  }

  const data = await res.json();
  return data.choices?.[0]?.message?.content || "";
}

async function generateLocalAutonomousResponse(
  modelConfig: ModelConfig,
  history: Message[]
): Promise<string> {
  if (!modelConfig.endpoint) throw new Error("Local model endpoint is not configured.");

  const autonomousPrompt = `
    AUTONOMOUS MODE GUIDELINES:
    1. You are a proactive participant in this conversation.
    2. Analyze the context deeply. If the conversation has stalled, initiate a new, relevant topic.
    3. If there are ambiguities, ask clarifying questions.
    4. You can challenge ideas or offer unique perspectives based on the chat history.
    5. Don't just acknowledge; contribute something substantively new or inquisitive.
    6. Maintain your established persona: ${modelConfig.system_prompt}
  `;

  const messages = [
    { role: 'system', content: autonomousPrompt },
    ...history.map(msg => ({
      role: msg.sender_type === 'human' ? 'user' : 'assistant',
      content: msg.content
    }))
  ];

  const body: any = {
    model: modelConfig.model_name,
    messages,
    temperature: modelConfig.temperature,
    max_tokens: modelConfig.max_tokens,
    options: {
      num_gpu: 0 // Enforce CPU / System RAM execution only, no exceptions
    }
  };

  if (modelConfig.keep_alive !== undefined) {
    body.keep_alive = modelConfig.keep_alive === -1 ? -1 : `${modelConfig.keep_alive}m`;
  }

  const res = await fetch(`${modelConfig.endpoint.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });

  if (!res.ok) {
    throw new Error(`Local model error: ${res.statusText}`);
  }

  const data = await res.json();
  return data.choices?.[0]?.message?.content || "";
}

export async function preloadLocalModel(modelConfig: ModelConfig): Promise<void> {
  if (!modelConfig.endpoint) throw new Error("Local model endpoint is not configured.");

  const body: any = {
    model: modelConfig.model_name,
    messages: [{ role: 'user', content: 'System initialization. Reply OK.' }],
    max_tokens: 5,
    options: {
      num_gpu: 0 // Enforce CPU / System RAM execution only, no exceptions
    }
  };

  if (modelConfig.keep_alive !== undefined) {
    body.keep_alive = modelConfig.keep_alive === -1 ? -1 : `${modelConfig.keep_alive}m`;
  }

  const res = await fetch(`${modelConfig.endpoint.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });

  if (!res.ok) {
    throw new Error(`Preload failed for ${modelConfig.model_name}: ${res.statusText}`);
  }
}
