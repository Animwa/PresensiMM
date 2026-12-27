import { useEffect, useRef } from 'react';
import {
  Chart,
  ArcElement,
  BarElement,
  CategoryScale,
  LinearScale,
  Tooltip,
  Legend,
  DoughnutController,
  BarController,
} from 'chart.js';
import type { ThemeMode } from '../types';

Chart.register(
  ArcElement,
  BarElement,
  CategoryScale,
  LinearScale,
  Tooltip,
  Legend,
  DoughnutController,
  BarController
);

interface EvaluationChartsProps {
  theme: ThemeMode;
  hadir: number;
  izin: number;
  alfa: number;
  belum: number;
  desaLabels: string[];
  desaHadir: number[];
  desaIzin: number[];
  desaAlfa: number[];
  desaBelum: number[];
}

export function EvaluationCharts({
  theme,
  hadir,
  izin,
  alfa,
  belum,
  desaLabels,
  desaHadir,
  desaIzin,
  desaAlfa,
  desaBelum,
}: EvaluationChartsProps) {
  const doughnutRef = useRef<HTMLCanvasElement | null>(null);
  const barRef = useRef<HTMLCanvasElement | null>(null);
  const doughnutChartRef = useRef<Chart | null>(null);
  const barChartRef = useRef<Chart | null>(null);

  useEffect(() => {
    const isDark = theme === 'dark';
    const textColor = isDark ? '#c3d0e0' : '#3d4c5e';
    const gridColor = isDark ? 'rgba(168, 183, 201, 0.16)' : 'rgba(31, 43, 58, 0.09)';
    const borderColor = isDark ? '#283445' : '#f2f5f8';

    const total = hadir + izin + alfa + belum;
    const pct = (v: number) => (total > 0 ? ((v / total) * 100).toFixed(1) : '0.0');

    if (doughnutRef.current) {
      doughnutChartRef.current?.destroy();
      doughnutChartRef.current = new Chart(doughnutRef.current, {
        type: 'doughnut',
        data: {
          labels: [
            `Hadir (${pct(hadir)}%)`,
            `Izin (${pct(izin)}%)`,
            `Alfa (${pct(alfa)}%)`,
            `Belum (${pct(belum)}%)`,
          ],
          datasets: [
            {
              data: total > 0 ? [hadir, izin, alfa, belum] : [1],
              backgroundColor:
                total > 0
                  ? ['#15803d', '#c27a14', '#be123c', isDark ? '#54667e' : '#b7c4d3']
                  : [isDark ? '#334257' : '#d5dde7'],
              borderWidth: 2,
              borderColor,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: '64%',
          plugins: {
            legend: {
              position: 'bottom',
              labels: { color: textColor, boxWidth: 12, padding: 14, font: { family: 'Plus Jakarta Sans', size: 12 } },
            },
            tooltip: { enabled: total > 0 },
          },
        },
      });
    }

    if (barRef.current) {
      barChartRef.current?.destroy();
      barChartRef.current = new Chart(barRef.current, {
        type: 'bar',
        data: {
          labels: desaLabels,
          datasets: [
            { label: 'Hadir', data: desaHadir, backgroundColor: '#15803d', borderRadius: 4 },
            { label: 'Izin', data: desaIzin, backgroundColor: '#c27a14', borderRadius: 4 },
            { label: 'Alfa', data: desaAlfa, backgroundColor: '#be123c', borderRadius: 4 },
            {
              label: 'Belum',
              data: desaBelum,
              backgroundColor: isDark ? '#54667e' : '#b7c4d3',
              borderRadius: 4,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          scales: {
            x: {
              stacked: true,
              ticks: { color: textColor, font: { family: 'Plus Jakarta Sans', size: 11 } },
              grid: { display: false },
            },
            y: {
              stacked: true,
              beginAtZero: true,
              ticks: { color: textColor, precision: 0, font: { family: 'JetBrains Mono', size: 11 } },
              grid: { color: gridColor },
            },
          },
          plugins: {
            legend: {
              position: 'bottom',
              labels: { color: textColor, boxWidth: 12, padding: 14, font: { family: 'Plus Jakarta Sans', size: 12 } },
            },
          },
        },
      });
    }

    return () => {
      doughnutChartRef.current?.destroy();
      barChartRef.current?.destroy();
    };
  }, [theme, hadir, izin, alfa, belum, desaLabels, desaHadir, desaIzin, desaAlfa, desaBelum]);

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-3.5 lg:gap-6">
      <div className="rounded-xl lg:rounded-2xl border border-line bg-surface p-3.5 sm:p-4 lg:p-5 min-w-0">
        <h3 className="text-xs sm:text-[13px] lg:text-sm font-bold text-ink mb-2.5 lg:mb-4">
          Proporsi Kehadiran
        </h3>
        <div className="relative h-52 sm:h-56 lg:h-72 w-full">
          <canvas ref={doughnutRef} />
        </div>
      </div>

      <div className="rounded-xl lg:rounded-2xl border border-line bg-surface p-3.5 sm:p-4 lg:p-5 min-w-0">
        <h3 className="text-xs sm:text-[13px] lg:text-sm font-bold text-ink mb-2.5 lg:mb-4">
          Perbandingan per Desa
        </h3>
        <div className="relative h-52 sm:h-56 lg:h-72 w-full">
          <canvas ref={barRef} />
        </div>
      </div>
    </div>
  );
}
