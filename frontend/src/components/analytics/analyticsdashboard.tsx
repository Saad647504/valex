'use client';

import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { TrendingUp, Users, Clock, Target, ArrowLeft, BarChart3 } from 'lucide-react';
import { analyticsAPI } from '@/lib/api';
import { useAuth } from '@/contexts/authcontext';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, LineChart, Line } from 'recharts';

interface AnalyticsData {
  userInfo?: {
    name: string;
    email: string;
    memberSince: string;
    totalProjects: number;
  };
  taskMetrics: {
    total: number;
    completed: number;
    inProgress: number;
    todo: number;
    completionRate: number;
    averageCompletionTime: number;
  };
  productivityData: Array<{
    week: string;
    tasksCompleted: number;
    focusHours: number;
  }>;
  projectContributions: Array<{
    projectName: string;
    tasksCompleted: number;
    percentage: number;
  }>;
  priorityDistribution: Array<{
    priority: string;
    count: number;
  }>;
  dailyActivity: Array<{
    date: string;
    tasksCompleted: number;
    focusMinutes: number;
  }>;
  insights: Array<{
    type: 'success' | 'warning' | 'info';
    message: string;
  }>;
  isDemoData?: boolean;
  isPersonalAnalytics?: boolean;
}

interface AnalyticsDashboardProps {
  userId?: string;
  onBack?: () => void;
}

const COLORS = ['#d98c3f', '#2f7a53', '#8a6d1f', '#b5572f'];
const TOOLTIP_STYLE = {
  backgroundColor: '#fffdf8',
  border: '1px solid #e5dfd3',
  borderRadius: '12px',
  color: '#1a1a1a',
  fontSize: '13px',
  fontWeight: 500,
  padding: '12px 16px',
  boxShadow: '0 8px 32px rgba(26,26,26,0.12)',
  zIndex: 1000,
};

export default function AnalyticsDashboard({ userId, onBack }: AnalyticsDashboardProps) {
  const { user } = useAuth();
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (user?.id) {
      loadAnalytics();
    }
  }, [userId, user?.id]);

  const loadAnalytics = async () => {
    if (!user?.id) return;

    try {
      const data = await analyticsAPI.getPersonalAnalytics(user.id);
      setAnalytics(data);
    } finally {
      setLoading(false);
    }
  };

  if (!user) {
    return (
      <div className="min-h-screen bg-bg relative">
        <div className="relative z-10">
          <div className="flex items-center justify-between p-6">
            <h1 className="text-2xl font-heading font-bold text-ink">Personal Analytics</h1>
            {onBack && (
              <button
                onClick={onBack}
                className="flex items-center gap-2 border border-line text-ink px-4 py-2 rounded-btn hover:bg-surface duration transition-colors ease-smooth"
              >
                <ArrowLeft className="w-4 h-4" />
                Back
              </button>
            )}
          </div>

          <div className="max-w-md mx-auto mt-20 p-6">
            <div className="bg-surface p-8 rounded-card border border-line shadow-card text-center">
              <BarChart3 className="w-16 h-16 text-cta mx-auto mb-4" />
              <h2 className="text-xl font-heading font-bold text-ink mb-4">Personal Analytics</h2>
              <p className="text-muted mb-6 leading-relaxed text-sm">
                Sign in to view your personal task analytics, completion rates, and performance insights.
              </p>
              <button
                onClick={() => {
                  if (onBack) onBack();
                  setTimeout(() => {
                    // Navigate to login by simulating the navigation
                    if (typeof window !== 'undefined') {
                      const event = new CustomEvent('navigate', { detail: 'login' });
                      window.dispatchEvent(event);
                    }
                  }, 100);
                }}
                className="rounded-btn bg-cta text-white px-6 py-3 font-semibold hover:opacity-90 transition-opacity duration-150"
              >
                Sign In to View Analytics
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-bg relative">
        <div className="relative z-20">
          <div className="relative z-10 border-b border-line bg-surface">
            <div className="max-w-7xl mx-auto px-4 h-12 flex items-center justify-between">
              <div className="flex items-center space-x-3">
                {onBack && (
                  <motion.button
                    whileHover={{ x: -2 }}
                    whileTap={{ scale: 0.95 }}
                    onClick={onBack}
                    className="flex items-center gap-2 text-muted hover:text-ink transition-colors text-xs font-medium group"
                  >
                    <svg className="w-3.5 h-3.5 group-hover:text-cta transition-colors" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                    </svg>
                    <span>Back</span>
                  </motion.button>
                )}

                <div className="h-4 w-px bg-line" />

                <div className="flex items-center space-x-3">
                  <div>
                    <h1 className="text-lg font-heading font-bold text-ink">Personal Analytics</h1>
                    <div className="flex items-center space-x-3 text-xs">
                      <span className="text-muted">Loading Performance Data</span>
                      <div className="w-1.5 h-1.5 rounded-full bg-cta animate-pulse"></div>
                      <span className="text-cta font-medium">Real-time data</span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex items-center space-x-4">
                <div className="w-1.5 h-1.5 bg-cta rounded-full animate-pulse"></div>
              </div>
            </div>
          </div>

          <div className="relative z-10 max-w-7xl mx-auto p-6">
            <div className="flex items-center justify-center min-h-[70vh]">
              <div className="text-center">
                <div className="w-8 h-8 border-2 border-line border-t-cta rounded-full animate-spin mx-auto mb-4"></div>
                <div className="text-muted text-sm">Loading your analytics...</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!analytics) {
    return null;
  }

  return (
    <div className="min-h-screen bg-bg relative">
      <div className="relative z-20">
        <div className="relative z-10 border-b border-line bg-surface">
          <div className="max-w-7xl mx-auto px-4 h-12 flex items-center justify-between">
            <div className="flex items-center space-x-3">
              {onBack && (
                <motion.button
                  whileHover={{ x: -2 }}
                  whileTap={{ scale: 0.95 }}
                  onClick={onBack}
                  className="flex items-center gap-2 text-muted hover:text-ink transition-colors text-xs font-medium group"
                >
                  <svg className="w-3.5 h-3.5 group-hover:text-cta transition-colors" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                  </svg>
                  <span>Back</span>
                </motion.button>
              )}

              <div className="h-4 w-px bg-line" />

              <div className="flex items-center space-x-3">
                <div>
                  <h1 className="text-lg font-heading font-bold text-ink">Personal Analytics</h1>
                  <div className="flex items-center space-x-3 text-xs">
                    <span className="text-muted">Your Performance</span>
                    <div className="w-1.5 h-1.5 rounded-full bg-cta animate-pulse"></div>
                    <span className="text-cta font-medium">{analytics.taskMetrics.completionRate}% completion</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center space-x-4">
              <div className="hidden md:flex items-center space-x-4 px-3 py-1.5 bg-bg border border-line rounded-btn">
                <div className="flex items-center space-x-1.5 text-xs">
                  <div className="w-1.5 h-1.5 bg-emerald-500 rounded-full"></div>
                  <span className="text-muted font-medium">{analytics.taskMetrics.completed} Completed</span>
                </div>
                <div className="flex items-center space-x-1.5 text-xs">
                  <div className="w-1.5 h-1.5 bg-cta rounded-full"></div>
                  <span className="text-muted font-medium">{analytics.taskMetrics.total} Total</span>
                </div>
              </div>
              <div className="w-1.5 h-1.5 bg-emerald-500 rounded-full"></div>
            </div>
          </div>
        </div>

        <div className="relative z-10 max-w-7xl mx-auto p-6">
          <div className="mb-8">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <MetricCard
                title="Total Tasks"
                value={analytics.taskMetrics.total}
                icon={<Target className="w-4 h-4" />}
              />
              <MetricCard
                title="Completed"
                value={analytics.taskMetrics.completed}
                icon={<TrendingUp className="w-4 h-4" />}
              />
              <MetricCard
                title="In Progress"
                value={analytics.taskMetrics.inProgress}
                icon={<Clock className="w-4 h-4" />}
              />
              <MetricCard
                title="Completion Rate"
                value={`${analytics.taskMetrics.completionRate}%`}
                icon={<Users className="w-4 h-4" />}
              />
            </div>
          </div>

          {/* Charts Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
            {/* Productivity Chart */}
            <div className="bg-surface border border-line rounded-card shadow-card p-6">
              <div className="flex items-center justify-between mb-6">
                <h3 className="text-lg font-heading font-bold text-ink">Weekly Productivity</h3>
                <div className="flex items-center space-x-4 text-xs">
                  <div className="flex items-center space-x-1">
                    <div className="w-3 h-3 bg-cta rounded"></div>
                    <span className="text-muted">Tasks</span>
                  </div>
                  <div className="flex items-center space-x-1">
                    <div className="w-3 h-3 bg-emerald-600 rounded"></div>
                    <span className="text-muted">Focus Hours</span>
                  </div>
                </div>
              </div>
              {analytics.productivityData.length > 0 ? (
                <ResponsiveContainer width="100%" height={260}>
                  <BarChart
                    data={analytics.productivityData}
                    margin={{ top: 10, right: 30, left: 20, bottom: 5 }}
                    barCategoryGap="20%"
                  >
                    <CartesianGrid strokeDasharray="2 2" stroke="#e5dfd3" strokeOpacity={0.8} />
                    <XAxis
                      dataKey="week"
                      stroke="#6b6b6b"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                    />
                    <YAxis
                      stroke="#6b6b6b"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                    />
                    <Tooltip
                      contentStyle={TOOLTIP_STYLE}
                      wrapperStyle={{ zIndex: 1000 }}
                      cursor={{ fill: 'rgba(26,26,26,0.04)' }}
                    />
                    <Bar
                      dataKey="tasksCompleted"
                      fill="#d98c3f"
                      name="Tasks Completed"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={40}
                    />
                    <Bar
                      dataKey="focusHours"
                      fill="#2f7a53"
                      name="Focus Hours"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={40}
                    />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-[260px] flex items-center justify-center text-muted">
                  <div className="text-center">
                    <div className="w-20 h-20 bg-bg rounded-full flex items-center justify-center mb-4 mx-auto">
                      <BarChart3 className="w-8 h-8 opacity-50" />
                    </div>
                    <p className="text-sm">Complete tasks to see productivity trends</p>
                  </div>
                </div>
              )}
            </div>

            {/* Priority Distribution */}
            <div className="bg-surface border border-line rounded-card shadow-card p-6">
              <div className="flex items-center justify-between mb-6">
                <h3 className="text-lg font-heading font-bold text-ink">Priority Distribution</h3>
                <div className="text-xs text-muted">
                  {analytics.priorityDistribution.length > 0
                    ? `${analytics.taskMetrics.total} total tasks`
                    : 'No tasks yet'
                  }
                </div>
              </div>
              {analytics.priorityDistribution.length > 0 ? (
                <ResponsiveContainer width="100%" height={280}>
                  <PieChart margin={{ top: 20, right: 30, left: 20, bottom: 20 }}>
                    <Pie
                      data={analytics.priorityDistribution}
                      cx="50%"
                      cy="45%"
                      labelLine={false}
                      label={({ priority, percent }) => `${priority} (${(percent! * 100).toFixed(0)}%)`}
                      outerRadius={80}
                      innerRadius={30}
                      fill="#d98c3f"
                      dataKey="count"
                      fontSize={11}
                      strokeWidth={2}
                      stroke="#fffdf8"
                    >
                      {analytics.priorityDistribution.map((_, index) => (
                        <Cell
                          key={`cell-${index}`}
                          fill={COLORS[index % COLORS.length]}
                        />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={TOOLTIP_STYLE}
                      labelStyle={{ color: '#1a1a1a' }}
                      itemStyle={{ color: '#1a1a1a' }}
                      wrapperStyle={{ zIndex: 1000 }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-[280px] flex items-center justify-center text-muted">
                  <div className="text-center">
                    <div className="w-20 h-20 bg-bg rounded-full flex items-center justify-center mb-4 mx-auto">
                      <Target className="w-8 h-8 opacity-50" />
                    </div>
                    <p className="text-sm">Add tasks with priorities to see distribution</p>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Daily Activity Chart */}
          <div className="grid grid-cols-1 gap-6 mb-8">
            <div className="bg-surface border border-line rounded-card shadow-card p-6">
              <div className="flex items-center justify-between mb-6">
                <div>
                  <h3 className="text-lg font-heading font-bold text-ink">Daily Activity</h3>
                  <p className="text-xs text-muted mt-1">Last 14 days performance</p>
                </div>
                <div className="flex items-center space-x-4 text-xs">
                  <div className="flex items-center space-x-1">
                    <div className="w-3 h-3 bg-emerald-600 rounded-full"></div>
                    <span className="text-muted">Tasks</span>
                  </div>
                  <div className="flex items-center space-x-1">
                    <div className="w-3 h-3 bg-cta rounded-full"></div>
                    <span className="text-muted">Focus Min</span>
                  </div>
                </div>
              </div>
              {analytics.dailyActivity.length > 0 ? (
                <ResponsiveContainer width="100%" height={240}>
                  <LineChart
                    data={analytics.dailyActivity}
                  margin={{ top: 20, right: 30, left: 20, bottom: 5 }}
                >
                  <CartesianGrid strokeDasharray="2 2" stroke="#e5dfd3" strokeOpacity={0.8} />
                  <XAxis
                    dataKey="date"
                    stroke="#6b6b6b"
                    fontSize={10}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(value) => {
                      const date = new Date(value);
                      return `${date.getMonth() + 1}/${date.getDate()}`;
                    }}
                  />
                  <YAxis
                    stroke="#6b6b6b"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip
                    contentStyle={TOOLTIP_STYLE}
                    wrapperStyle={{ zIndex: 1000 }}
                    labelFormatter={(value) => {
                      const date = new Date(value);
                      return date.toLocaleDateString('en-US', {
                        weekday: 'short',
                        month: 'short',
                        day: 'numeric'
                      });
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="tasksCompleted"
                    stroke="#2f7a53"
                    strokeWidth={3}
                    name="Tasks Completed"
                    dot={{ fill: '#2f7a53', strokeWidth: 2, r: 4 }}
                    activeDot={{ r: 6, stroke: '#2f7a53', strokeWidth: 2, fill: '#fffdf8' }}
                  />
                  <Line
                    type="monotone"
                    dataKey="focusMinutes"
                    stroke="#d98c3f"
                    strokeWidth={3}
                    name="Focus Minutes"
                    dot={{ fill: '#d98c3f', strokeWidth: 2, r: 4 }}
                    activeDot={{ r: 6, stroke: '#d98c3f', strokeWidth: 2, fill: '#fffdf8' }}
                  />
                </LineChart>
              </ResponsiveContainer>
              ) : (
                <div className="h-[240px] flex items-center justify-center text-muted">
                  <div className="text-center">
                    <div className="w-20 h-20 bg-bg rounded-full flex items-center justify-center mb-4 mx-auto">
                      <TrendingUp className="w-8 h-8 opacity-50" />
                    </div>
                    <p className="text-sm">Complete tasks and focus sessions to see daily trends</p>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* AI Insights */}
          <div className="bg-surface border border-line rounded-card shadow-card p-6">
            <div className="flex items-center space-x-2 mb-6">
              <h3 className="text-lg font-heading font-bold text-ink">AI Insights</h3>
            </div>
            <div className="space-y-3">
              {analytics.insights.map((insight, index) => (
                <div
                  key={index}
                  className={`p-4 rounded-btn border text-sm ${
                    insight.type === 'success'
                      ? 'bg-emerald-500/10 text-emerald-700 border-emerald-500/30' :
                    insight.type === 'warning'
                      ? 'bg-amber-500/10 text-amber-700 border-amber-500/30' :
                      'bg-pastel-lavender/60 text-[#6b5ca8] border-[rgba(107,92,168,0.3)]'
                  }`}
                >
                  {insight.message}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function MetricCard({ title, value, icon }: {
  title: string;
  value: string | number;
  icon: React.ReactNode;
}) {
  return (
    <div className="bg-surface border border-line rounded-card shadow-card p-6 hover:bg-bg transition-all duration-200">
      <div className="flex items-center">
        <div className="flex-1">
          <div className="text-3xl font-heading font-bold text-ink mb-2 tracking-tight">{value}</div>
          <div className="text-sm text-muted">{title}</div>
        </div>
        <div className="text-cta opacity-80 ml-4">
          <div className="w-10 h-10 rounded-btn bg-cta/10 flex items-center justify-center">
            {icon}
          </div>
        </div>
      </div>
    </div>
  );
}
