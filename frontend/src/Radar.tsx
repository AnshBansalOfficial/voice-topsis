import { PolarAngleAxis, PolarGrid, PolarRadiusAxis, Radar, RadarChart, ResponsiveContainer } from 'recharts'
import { critName } from './labels'

interface Props {
  singer: Record<string, number>
  field?: Record<string, number>     // median of ranked entries, for comparison
}

export function VoiceRadar({ singer, field }: Props) {
  const data = Object.keys(singer).map(k => ({ k: critName(k), singer: singer[k], field: field?.[k] ?? 0 }))
  if (data.length < 3) {
    return <p className="muted small">A profile chart needs 3 or more criteria; this contest uses {data.length}.</p>
  }
  return (
    <ResponsiveContainer width="100%" height={280}>
      <RadarChart data={data} outerRadius="70%">
        <PolarGrid stroke="var(--rule-strong)" />
        <PolarAngleAxis dataKey="k" tick={{ fill: 'var(--ink)', fontSize: 12 }} />
        <PolarRadiusAxis domain={[0, 100]} tick={false} axisLine={false} />
        {field && <Radar name="Typical entry" dataKey="field" stroke="var(--ref)" fill="var(--ref)" fillOpacity={0.1} strokeDasharray="4 3" isAnimationActive={false} />}
        <Radar name="Singer" dataKey="singer" stroke="var(--voice)" fill="var(--voice)" fillOpacity={0.16} strokeWidth={2} isAnimationActive={false} />
      </RadarChart>
    </ResponsiveContainer>
  )
}
