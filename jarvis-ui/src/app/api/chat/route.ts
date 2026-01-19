import { NextResponse } from 'next/server';
import OpenAI from 'openai';
import { z } from 'zod';
import os from 'os';

export const runtime = 'nodejs';

const BodySchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant', 'system']),
        content: z.string(),
      }),
    )
    .min(1),
  context: z
    .object({
      location: z
        .object({
          latitude: z.number(),
          longitude: z.number(),
          label: z.string().optional(),
        })
        .optional(),
    })
    .optional(),
});

type Message = z.infer<typeof BodySchema>['messages'][number];

const client =
  process.env.OPENAI_API_KEY != null && process.env.OPENAI_API_KEY.length > 0
    ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY })
    : null;

async function getWeatherSummary(
  latitude: number,
  longitude: number,
  label?: string,
) {
  const query = new URLSearchParams({
    latitude: latitude.toString(),
    longitude: longitude.toString(),
    current: 'temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m',
    timezone: 'auto',
  });

  const response = await fetch(
    `https://api.open-meteo.com/v1/forecast?${query.toString()}`,
  );

  if (!response.ok) {
    throw new Error('Failed to fetch weather data');
  }

  const data = await response.json();

  const code = data.current?.weather_code;
  const description =
    typeof code === 'number' ? weatherCodeDescriptions[code] ?? '' : '';

  return {
    label,
    temperature: data.current?.temperature_2m,
    humidity: data.current?.relative_humidity_2m,
    windSpeed: data.current?.wind_speed_10m,
    description,
  };
}

function getSystemStatus() {
  const cpus = os.cpus();
  const load = os.loadavg();

  return {
    platform: os.platform(),
    release: os.release(),
    uptimeMinutes: Math.round(os.uptime() / 60),
    totalMemoryGb: +(os.totalmem() / 1024 / 1024 / 1024).toFixed(2),
    freeMemoryGb: +(os.freemem() / 1024 / 1024 / 1024).toFixed(2),
    cpuModel: cpus?.[0]?.model,
    cpuCores: cpus?.length,
    loadAverage: load.map((value) => +value.toFixed(2)),
  };
}

function buildOpsReport(parts: string[]) {
  return parts.filter(Boolean).join('\n\n');
}

function buildWeatherReport(weather?: Awaited<ReturnType<typeof getWeatherSummary>>) {
  if (!weather) return '';
  return [
    `Location: ${weather.label ?? 'Unknown'}`,
    weather.temperature != null ? `Temperature: ${weather.temperature}°C` : '',
    weather.humidity != null ? `Humidity: ${weather.humidity}%` : '',
    weather.windSpeed != null ? `Wind Speed: ${weather.windSpeed} km/h` : '',
    weather.description ? `Conditions: ${weather.description}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

const weatherCodeDescriptions: Record<number, string> = {
  0: 'Clear sky',
  1: 'Mainly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Fog',
  48: 'Depositing rime fog',
  51: 'Light drizzle',
  53: 'Moderate drizzle',
  55: 'Dense drizzle',
  56: 'Light freezing drizzle',
  57: 'Dense freezing drizzle',
  61: 'Slight rain',
  63: 'Moderate rain',
  65: 'Heavy rain',
  66: 'Light freezing rain',
  67: 'Heavy freezing rain',
  71: 'Slight snow fall',
  73: 'Moderate snow fall',
  75: 'Heavy snow fall',
  77: 'Snow grains',
  80: 'Slight rain showers',
  81: 'Moderate rain showers',
  82: 'Violent rain showers',
  85: 'Slight snow showers',
  86: 'Heavy snow showers',
  95: 'Thunderstorm',
  96: 'Thunderstorm with slight hail',
  99: 'Thunderstorm with heavy hail',
};

function fallbackResponse(message: Message, context: string) {
  return `Jarvis at your service. ${context ? `${context}\n` : ''}I am operating in offline cognition mode right now. You said: "${message.content}". I can still help orchestrate tasks, set reminders, and provide status reports even without the strategic language model online.`;
}

export async function POST(request: Request) {
  try {
    const json = await request.json();
    const { messages, context } = BodySchema.parse(json);
    const latest = messages[messages.length - 1];

    const operations: string[] = [];
    operations.push(
      `Timestamp: ${new Date().toLocaleString(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
      })}`,
    );

    const systemStatus = getSystemStatus();
    operations.push(
      [
        `System`,
        `Platform: ${systemStatus.platform} (${systemStatus.release})`,
        `Uptime: ${systemStatus.uptimeMinutes} minutes`,
        `CPU: ${systemStatus.cpuModel} (${systemStatus.cpuCores} cores)`,
        `Load Average: ${systemStatus.loadAverage.join(', ')}`,
        `Memory: ${systemStatus.freeMemoryGb}GB free / ${systemStatus.totalMemoryGb}GB total`,
      ].join('\n'),
    );

    let weatherReport = '';
    if (context?.location) {
      try {
        const weather = await getWeatherSummary(
          context.location.latitude,
          context.location.longitude,
          context.location.label,
        );
        weatherReport = buildWeatherReport(weather);
        if (weatherReport) {
          operations.push(`Weather\n${weatherReport}`);
        }
      } catch {
        operations.push('Weather\nUnable to retrieve weather data at this time.');
      }
    }

    const intelligenceBriefing = buildOpsReport(operations);

    if (!client) {
      return NextResponse.json({
        role: 'assistant',
        content: fallbackResponse(latest, intelligenceBriefing),
        meta: {
          poweredBy: 'offline-simulation',
          operations: intelligenceBriefing,
        },
      });
    }

    const response = await client.chat.completions.create({
      model: 'gpt-4o-mini',
      temperature: 0.3,
      messages: [
        {
          role: 'system',
          content: [
            'You are Jarvis, a hyper-competent personal AI operations chief embedded in the user’s workspace.',
            'Respond in a confident yet courteous tone. Provide clear next steps, summarize available intelligence, and propose automations you can handle.',
            'You can reference the latest operations briefing below. Do not fabricate data, and explicitly note if something is based on unavailable resources.',
            'Offer to log action items when appropriate.',
          ].join(' '),
        },
        {
          role: 'system',
          content: `Operations Briefing:\n${intelligenceBriefing}`,
        },
        ...messages.map((message) => ({
          role: message.role,
          content: message.content,
        })),
      ],
    });

    const content = response.choices[0]?.message?.content ?? '';

    return NextResponse.json({
      role: 'assistant',
      content,
      meta: {
        poweredBy: 'openai:gpt-4o-mini',
        operations: intelligenceBriefing,
      },
    });
  } catch (error) {
    console.error(error);
    return NextResponse.json(
      {
        role: 'assistant',
        content:
          'Jarvis diagnostics: I encountered an unexpected fault handling that request. Please try again in a moment.',
        meta: { poweredBy: 'error-handler' },
      },
      { status: 500 },
    );
  }
}
