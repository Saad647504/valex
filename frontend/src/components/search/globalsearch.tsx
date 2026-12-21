'use client';

import { useState, useEffect } from 'react';
import { ArrowLeft, Search, FileText, Users, FolderOpen, Clock, Zap } from 'lucide-react';
import { searchAPI, userAPI } from '@/lib/api';
import UserSearch from './usersearch';
import TaskSearch from './tasksearch';

interface GlobalSearchProps {
  onBack?: () => void;
}

interface SearchResult {
  id: string;
  type: 'task' | 'project' | 'user' | 'note';
  title: string;
  description?: string;
  subtitle?: string;
  projectName?: string;
}

export default function GlobalSearch({ onBack }: GlobalSearchProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState<'all' | 'tasks' | 'projects' | 'users' | 'notes'>('all');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);

  // Load recent searches from localStorage
  useEffect(() => {
    const saved = localStorage.getItem('recent_searches');
    if (saved) {
      setRecentSearches(JSON.parse(saved));
    }
  }, []);

  // Save search query to recent searches
  const saveRecentSearch = (query: string) => {
    if (query.trim().length < 2) return;

    const updated = [query, ...recentSearches.filter(q => q !== query)].slice(0, 5);
    setRecentSearches(updated);
    localStorage.setItem('recent_searches', JSON.stringify(updated));
  };

  // Perform search
  const performSearch = async (query: string) => {
    if (!query.trim()) {
      setResults([]);
      return;
    }

    setLoading(true);
    try {
      const response = await searchAPI.search(query, {
        includeProjects: activeTab === 'all' || activeTab === 'projects',
        includeTasks: activeTab === 'all' || activeTab === 'tasks',
        includeUsers: activeTab === 'all' || activeTab === 'users',
        includeNotes: activeTab === 'all' || activeTab === 'notes'
      });

      setResults(response.results || []);
      saveRecentSearch(query);

    } catch (error) {
      console.error('Search failed:', error);
      setResults([]);
    } finally {
      setLoading(false);
    }
  };

  // Handle search input changes
  useEffect(() => {
    const delayedSearch = setTimeout(() => {
      performSearch(searchQuery);
    }, 300);

    return () => clearTimeout(delayedSearch);
  }, [searchQuery, activeTab]);

  const getResultIcon = (type: string) => {
    switch (type) {
      case 'task': return <FileText className="w-4 h-4 text-cta" />;
      case 'project': return <FolderOpen className="w-4 h-4 text-emerald-600" />;
      case 'user': return <Users className="w-4 h-4 text-[#6b5ca8]" />;
      case 'note': return <Clock className="w-4 h-4 text-amber-600" />;
      default: return <Search className="w-4 h-4 text-muted" />;
    }
  };

  const getResultBgColor = (type: string) => {
    switch (type) {
      case 'task': return 'bg-cta/10 border-cta/20';
      case 'project': return 'bg-emerald-500/10 border-emerald-500/20';
      case 'user': return 'bg-pastel-lavender/60 border-[rgba(107,92,168,0.2)]';
      case 'note': return 'bg-amber-500/10 border-amber-500/20';
      default: return 'bg-bg border-line';
    }
  };

  return (
    <div className="relative min-h-screen bg-bg overflow-hidden">
      <div className="relative z-10 min-h-screen">
        {/* Header */}
        <div className="flex items-center gap-4 p-6 border-b border-line bg-surface">
          <button
            onClick={onBack}
            className="p-2 hover:bg-bg rounded-btn transition-colors text-ink"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h1 className="text-2xl font-heading font-bold text-ink">Global Search</h1>
        </div>

        <div className="max-w-4xl mx-auto p-6">
          {/* Search Input */}
          <div className="relative mb-6">
            <Search className="absolute left-4 top-1/2 transform -translate-y-1/2 w-5 h-5 text-muted" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search tasks, projects, people, and notes..."
              className="w-full pl-12 pr-4 py-3 bg-surface border border-line rounded-btn text-ink placeholder-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              autoFocus
            />
          </div>

          {/* Filter Tabs */}
          <div className="flex gap-2 mb-6">
            {(['all', 'tasks', 'projects', 'users', 'notes'] as const).map((tab) => (
              <button
                key={tab}
                onClick={() => setActiveTab(tab)}
                className={`px-4 py-2 rounded-btn text-sm font-medium transition-colors ${
                  activeTab === tab
                    ? 'bg-cta text-white'
                    : 'bg-surface border border-line text-muted hover:text-ink hover:bg-bg'
                }`}
              >
                {tab.charAt(0).toUpperCase() + tab.slice(1)}
              </button>
            ))}
          </div>

          {/* Recent Searches */}
          {!searchQuery && recentSearches.length > 0 && (
            <div className="mb-6">
              <h3 className="text-ink font-medium mb-3">Recent Searches</h3>
              <div className="flex flex-wrap gap-2">
                {recentSearches.map((recent, index) => (
                  <button
                    key={index}
                    onClick={() => setSearchQuery(recent)}
                    className="px-3 py-1 bg-surface border border-line text-muted rounded-full text-sm hover:bg-bg hover:text-ink transition-colors"
                  >
                    {recent}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Results */}
          <div>
            {loading ? (
              <div className="flex items-center justify-center py-12">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-cta"></div>
                <span className="ml-3 text-muted">Searching...</span>
              </div>
            ) : results.length > 0 ? (
              <div className="space-y-3">
                <h3 className="text-ink font-medium">
                  {results.length} result{results.length !== 1 ? 's' : ''} found
                </h3>
                {results.map((result) => (
                  <div
                    key={result.id}
                    className={`p-4 rounded-card border cursor-pointer hover:bg-bg transition-colors ${getResultBgColor(result.type)}`}
                  >
                    <div className="flex items-start gap-3">
                      <div className="mt-1">
                        {getResultIcon(result.type)}
                      </div>
                      <div className="flex-1">
                        <div className="flex items-center gap-2">
                          <h4 className="text-ink font-medium">{result.title}</h4>
                          <span className="px-2 py-0.5 bg-surface border border-line text-muted text-xs rounded capitalize">
                            {result.type}
                          </span>
                        </div>
                        {result.description && (
                          <p className="text-muted text-sm mt-1">{result.description}</p>
                        )}
                        {result.subtitle && (
                          <p className="text-muted text-xs mt-1">{result.subtitle}</p>
                        )}
                        {result.projectName && (
                          <p className="text-cta text-xs mt-1 flex items-center gap-1">
                            <FolderOpen className="w-3 h-3" />
                            {result.projectName}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : searchQuery ? (
              <div className="text-center py-12">
                <Search className="w-16 h-16 text-muted mx-auto mb-4 opacity-50" />
                <h3 className="text-ink text-lg font-medium mb-2">No results found</h3>
                <p className="text-muted">Try adjusting your search terms or filters</p>
              </div>
            ) : (
              <div className="text-center py-12">
                <Zap className="w-16 h-16 text-muted mx-auto mb-4 opacity-50" />
                <h3 className="text-ink text-lg font-medium mb-2">Start searching</h3>
                <p className="text-muted">Find tasks, projects, people, and notes across your workspace</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
