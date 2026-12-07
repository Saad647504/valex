'use client';

import { useState } from 'react';
import { motion } from 'framer-motion';
import { X, Search, Filter, Tag, User, Loader2 } from 'lucide-react';
import { searchAPI } from '@/lib/api';

interface SearchResult {
  tasks: any[];
  totalCount: number;
  facets: {
    statuses: Array<{ value: string; count: number }>;
    priorities: Array<{ value: string; count: number }>;
    assignees: Array<{ id: string; name: string; count: number }>;
  };
}

interface TaskSearchProps {
  projectId: string;
  onClose: () => void;
}

export default function TaskSearch({ projectId, onClose }: TaskSearchProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [filters, setFilters] = useState({
    status: [] as string[],
    priority: [] as string[]
  });

  const handleSearch = async () => {
    setLoading(true);
    try {
      const data = await searchAPI.searchTasks({
        projectId,
        filters: {
          query: query || undefined,
          status: filters.status.length > 0 ? filters.status : undefined,
          priority: filters.priority.length > 0 ? filters.priority : undefined,
        },
        page: 1,
        limit: 20,
      });
      setResults(data);
    } catch (error) {
      console.error('Search failed:', error);
    } finally {
      setLoading(false);
    }
  };

  const toggleFilter = (type: 'status' | 'priority', value: string) => {
    setFilters(prev => ({
      ...prev,
      [type]: prev[type].includes(value)
        ? prev[type].filter(v => v !== value)
        : [...prev[type], value]
    }));
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      className="fixed inset-0 bg-ink/20 flex items-center justify-center z-50 p-4"
    >
      <motion.div
        initial={{ scale: 0.98, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.98, opacity: 0 }}
        transition={{ duration: 0.18 }}
        className="w-full max-w-4xl mx-4 max-h-[90vh] overflow-hidden"
      >
        <div className="bg-surface border border-line rounded-card shadow-card overflow-hidden flex flex-col max-h-[90vh]">

          <div className="flex justify-between items-center p-6 border-b border-line">
            <div>
              <h2 className="text-lg font-bold text-ink font-heading mb-0.5">Search tasks</h2>
              <p className="text-muted text-sm">Find tasks across this project</p>
            </div>
            <button
              onClick={onClose}
              aria-label="Close"
              className="w-8 h-8 rounded-full bg-bg hover:bg-line/60 flex items-center justify-center text-muted hover:text-ink duration transition-colors ease-smooth focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-6 border-b border-line">
            <div className="flex gap-3">
              <div className="flex-1 relative">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-muted" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search tasks, descriptions, or task keys..."
                  className="w-full pl-10 pr-4 py-2.5 bg-bg border border-line rounded-btn text-ink placeholder-muted focus:outline-none focus:ring-2 focus:ring-accent"
                  onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
                />
              </div>
              <button
                onClick={handleSearch}
                disabled={loading}
                className="px-5 py-2.5 rounded-btn bg-ink text-white font-semibold text-sm duration transition-opacity ease-smooth hover:opacity-90 disabled:opacity-40 flex items-center gap-2"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                Search
              </button>
            </div>
          </div>

          {results && (
            <div className="p-6 border-b border-line bg-bg">
              <div className="flex items-center gap-2 mb-4">
                <Filter className="w-4 h-4 text-muted" />
                <h4 className="text-sm font-semibold text-ink">Filter results</h4>
              </div>

              <div className="grid grid-cols-2 gap-6">
                <div>
                  <h5 className="text-xs font-semibold text-muted mb-2 uppercase tracking-wide">Status</h5>
                  <div className="space-y-2">
                    {results.facets.statuses.map(status => (
                      <label key={status.value} className="flex items-center group cursor-pointer">
                        <input
                          type="checkbox"
                          checked={filters.status.includes(status.value)}
                          onChange={() => toggleFilter('status', status.value)}
                          className="sr-only"
                        />
                        <div className={`w-4 h-4 rounded border duration transition-colors ease-smooth flex items-center justify-center ${
                          filters.status.includes(status.value) ? 'bg-ink border-ink' : 'border-line'
                        }`}>
                          {filters.status.includes(status.value) && <div className="w-1.5 h-1.5 bg-white rounded-sm" />}
                        </div>
                        <span className="ml-2.5 text-sm text-ink">
                          {status.value} <span className="text-muted">({status.count})</span>
                        </span>
                      </label>
                    ))}
                  </div>
                </div>

                <div>
                  <h5 className="text-xs font-semibold text-muted mb-2 uppercase tracking-wide">Priority</h5>
                  <div className="space-y-2">
                    {results.facets.priorities.map(priority => (
                      <label key={priority.value} className="flex items-center group cursor-pointer">
                        <input
                          type="checkbox"
                          checked={filters.priority.includes(priority.value)}
                          onChange={() => toggleFilter('priority', priority.value)}
                          className="sr-only"
                        />
                        <div className={`w-4 h-4 rounded border duration transition-colors ease-smooth flex items-center justify-center ${
                          filters.priority.includes(priority.value) ? 'bg-ink border-ink' : 'border-line'
                        }`}>
                          {filters.priority.includes(priority.value) && <div className="w-1.5 h-1.5 bg-white rounded-sm" />}
                        </div>
                        <span className="ml-2.5 text-sm text-ink">
                          {priority.value} <span className="text-muted">({priority.count})</span>
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              </div>

              <button
                onClick={handleSearch}
                className="mt-4 px-4 py-2 rounded-btn border border-line text-ink text-sm font-medium duration transition-colors ease-smooth hover:bg-surface flex items-center gap-2"
              >
                <Filter className="w-3.5 h-3.5" />
                Apply filters
              </button>
            </div>
          )}

          <div className="p-6 overflow-y-auto flex-1">
            {results && (
              <div>
                <div className="flex items-center gap-2 mb-4">
                  <Tag className="w-4 h-4 text-muted" />
                  <h3 className="text-sm font-semibold text-ink">
                    Found {results.totalCount} tasks
                  </h3>
                </div>

                <div className="space-y-2">
                  {results.tasks.map(task => (
                    <motion.div
                      key={task.id}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.18 }}
                      className="p-4 bg-bg border border-line rounded-card duration transition-colors ease-smooth hover:border-ink/20"
                    >
                      <div className="flex items-center gap-3 mb-1.5">
                        <h4 className="font-medium text-ink text-sm">{task.title}</h4>
                        <span className="text-xs bg-pastel-gray text-ink px-1.5 py-0.5 rounded-full font-medium">
                          {task.key}
                        </span>
                      </div>
                      {task.description && (
                        <p className="text-muted text-sm mb-2.5 line-clamp-2">
                          {task.description}
                        </p>
                      )}
                      <div className="flex flex-wrap items-center gap-3 text-xs text-muted">
                        <span>{task.status}</span>
                        <span>&middot;</span>
                        <span>{task.priority}</span>
                        {task.assignee && (
                          <>
                            <span>&middot;</span>
                            <span className="flex items-center gap-1">
                              <User className="w-3 h-3" />
                              {task.assignee.firstName} {task.assignee.lastName}
                            </span>
                          </>
                        )}
                        <span>&middot;</span>
                        <span>{task.column.name}</span>
                        {task._count?.comments > 0 && (
                          <>
                            <span>&middot;</span>
                            <span>{task._count.comments} comments</span>
                          </>
                        )}
                      </div>
                    </motion.div>
                  ))}
                </div>
              </div>
            )}

            {loading && (
              <div className="text-center py-8">
                <Loader2 className="w-6 h-6 animate-spin mx-auto mb-3 text-muted" />
                <div className="text-muted text-sm">Searching tasks...</div>
              </div>
            )}
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}
