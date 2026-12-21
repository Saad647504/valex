'use client';
import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Search, User, UserPlus, X, Crown, Shield, Eye, Zap } from 'lucide-react';
import { userAPI } from '@/lib/api';

interface User {
  id: string;
  username: string;
  firstName: string;
  lastName: string;
  email: string;
  avatar?: string;
  role: 'ADMIN' | 'MANAGER' | 'MEMBER';
}

interface UserSearchProps {
  onUserSelect?: (user: User) => void;
  onInvite?: (user: User) => void;
  placeholder?: string;
  showInviteButtons?: boolean;
  excludeUserIds?: string[];
}

const getRoleIcon = (role: string) => {
  switch (role) {
    case 'ADMIN': return <Crown className="w-3 h-3 text-[#6b5ca8]" />;
    case 'MANAGER': return <Shield className="w-3 h-3 text-red-600" />;
    case 'MEMBER': return <User className="w-3 h-3 text-emerald-600" />;
    default: return <User className="w-3 h-3 text-cta" />;
  }
};

const getRoleColor = (role: string) => {
  switch (role) {
    case 'ADMIN': return 'bg-pastel-lavender/60 text-[#6b5ca8] border-[rgba(107,92,168,0.3)]';
    case 'MANAGER': return 'bg-red-500/10 text-red-600 border-red-500/30';
    case 'MEMBER': return 'bg-emerald-500/10 text-emerald-700 border-emerald-500/30';
    default: return 'bg-cta/10 text-cta border-cta/30';
  }
};

export default function UserSearch({
  onUserSelect,
  onInvite,
  placeholder = "Search users...",
  showInviteButtons = true,
  excludeUserIds = []
}: UserSearchProps) {
  const [query, setQuery] = useState('');
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(false);
  const [showResults, setShowResults] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const searchRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const searchUsers = async () => {
      if (query.trim().length < 2) {
        setUsers([]);
        setShowResults(false);
        return;
      }

      setLoading(true);
      try {
        const response = await userAPI.searchUsers(query.trim());
        const filteredUsers = response.users.filter((user: User) => !excludeUserIds.includes(user.id));
        setUsers(filteredUsers);
        setShowResults(true);
        setSelectedIndex(-1);
      } catch (error) {
        console.error('Failed to search users:', error);
        setUsers([]);
      } finally {
        setLoading(false);
      }
    };

    const debounceTimer = setTimeout(searchUsers, 300);
    return () => clearTimeout(debounceTimer);
  }, [query, excludeUserIds]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!showResults || users.length === 0) return;

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setSelectedIndex(prev => (prev < users.length - 1 ? prev + 1 : prev));
        break;
      case 'ArrowUp':
        e.preventDefault();
        setSelectedIndex(prev => (prev > -1 ? prev - 1 : -1));
        break;
      case 'Enter':
        e.preventDefault();
        if (selectedIndex >= 0) {
          handleUserSelect(users[selectedIndex]);
        }
        break;
      case 'Escape':
        setShowResults(false);
        setQuery('');
        searchRef.current?.blur();
        break;
    }
  };

  const handleUserSelect = (user: User) => {
    if (onUserSelect) {
      onUserSelect(user);
    }
    setQuery('');
    setShowResults(false);
    setSelectedIndex(-1);
  };

  const handleInvite = (user: User, e: React.MouseEvent) => {
    e.stopPropagation();
    if (onInvite) {
      onInvite(user);
    }
  };

  // Close results when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (resultsRef.current && !resultsRef.current.contains(event.target as Node) &&
          searchRef.current && !searchRef.current.contains(event.target as Node)) {
        setShowResults(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <div className="relative">
      {/* Search Input */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-muted" />
        <input
          ref={searchRef}
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={handleKeyDown}
          onFocus={() => query.length >= 2 && setShowResults(true)}
          placeholder={placeholder}
          className="w-full pl-10 pr-4 py-3 bg-bg border border-line rounded-btn text-ink placeholder-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-accent transition-colors"
        />
        {query && (
          <button
            onClick={() => {
              setQuery('');
              setShowResults(false);
              setUsers([]);
            }}
            className="absolute right-3 top-1/2 transform -translate-y-1/2 text-muted hover:text-ink transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Search Results */}
      <AnimatePresence>
        {showResults && (
          <motion.div
            ref={resultsRef}
            initial={{ opacity: 0, y: -10, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.95 }}
            transition={{ duration: 0.15 }}
            className="absolute top-full left-0 right-0 mt-2 bg-surface border border-line rounded-card shadow-card z-50 max-h-80 overflow-y-auto"
          >
            {loading ? (
              <div className="flex items-center justify-center py-6">
                <div className="w-5 h-5 border-2 border-line border-t-cta rounded-full animate-spin"></div>
                <span className="ml-3 text-muted text-sm">Searching...</span>
              </div>
            ) : users.length === 0 ? (
              <div className="p-4 text-center">
                <div className="text-muted text-sm">
                  {query.length < 2 ? 'Type at least 2 characters' : 'No users found'}
                </div>
              </div>
            ) : (
              <div className="py-2">
                {users.map((user, index) => (
                  <motion.div
                    key={user.id}
                    initial={{ opacity: 0, x: -20 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: index * 0.05 }}
                    onClick={() => handleUserSelect(user)}
                    className={`px-4 py-3 flex items-center justify-between hover:bg-bg cursor-pointer transition-colors ${
                      selectedIndex === index ? 'bg-bg border-l-2 border-cta' : ''
                    }`}
                  >
                    <div className="flex items-center space-x-3 flex-1 min-w-0">
                      {/* Avatar */}
                      <div className="w-10 h-10 rounded-full bg-cta flex items-center justify-center text-white font-medium text-sm shrink-0">
                        {user.avatar ? (
                          <img
                            src={user.avatar}
                            alt={`${user.firstName} ${user.lastName}`}
                            className="w-full h-full rounded-full object-cover"
                          />
                        ) : (
                          `${user.firstName[0]}${user.lastName[0]}`
                        )}
                      </div>

                      {/* User Info */}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center space-x-2">
                          <div className="font-medium text-ink text-sm truncate">
                            {user.firstName} {user.lastName}
                          </div>
                          <div className={`flex items-center space-x-1 px-2 py-0.5 rounded-full text-xs border ${getRoleColor(user.role)}`}>
                            {getRoleIcon(user.role)}
                            <span className="font-medium capitalize">{user.role.toLowerCase()}</span>
                          </div>
                        </div>
                        <div className="text-muted text-xs truncate">
                          @{user.username} • {user.email}
                        </div>
                      </div>
                    </div>

                    {/* Invite Button */}
                    {showInviteButtons && onInvite && (
                      <motion.button
                        whileHover={{ scale: 1.05 }}
                        whileTap={{ scale: 0.95 }}
                        onClick={(e) => handleInvite(user, e)}
                        className="ml-3 p-2 bg-cta/10 hover:bg-cta/20 text-cta rounded-btn transition-colors shrink-0"
                      >
                        <UserPlus className="w-4 h-4" />
                      </motion.button>
                    )}
                  </motion.div>
                ))}
              </div>
            )}

            {/* Search Tips */}
            {query.length >= 2 && users.length > 0 && (
              <div className="px-4 py-2 border-t border-line bg-bg">
                <div className="text-xs text-muted flex items-center justify-between">
                  <span>↑↓ Navigate • Enter Select • Esc Close</span>
                  <span>{users.length} result{users.length !== 1 ? 's' : ''}</span>
                </div>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
