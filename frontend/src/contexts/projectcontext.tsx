'use client';

import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from './authcontext';
import { useSocket } from '@/hooks/usesocket';
import { projectAPI, taskAPI } from '@/lib/api';

interface Project {
  id: string;
  name: string;
  description: string;
  key: string;
  color: string;
  owner: {
    id: string;
    firstName: string;
    lastName: string;
    email: string;
  };
  members?: Array<{
    user: {
      id: string;
      firstName: string;
      lastName: string;
      email: string;
    };
    userId?: string;
    role: string;
  }>;
  columns: Column[];
}

interface Column {
  id: string;
  name: string;
  position: number;
  color: string;
  tasks: Task[];
}

interface Task {
  id: string;
  title: string;
  description: string;
  key: string;
  status: string;
  priority: string;
  position: number;
  estimatedMinutes?: number;
  assignee?: {
    id: string;
    firstName: string;
    lastName: string;
  };
  creator: {
    id: string;
    firstName: string;
    lastName: string;
  };
}

interface ProjectContextType {
  projects: Project[];
  currentProject: Project | null;
  loading: boolean;
  loadProjects: () => Promise<void>;
  loadProject: (id: string) => Promise<void>;
  createProject: (data: CreateProjectData) => Promise<void>;
  createTask: (data: CreateTaskData) => Promise<void>;
}

interface CreateProjectData {
  name: string;
  description: string;
  key: string;
  color: string;
}

interface CreateTaskData {
  title: string;
  description: string;
  projectId: string;
  columnId: string;
  assigneeId?: string;
  priority: string;
  estimatedMinutes?: number;
  useAI?: boolean;
}

const ProjectContext = createContext<ProjectContextType | undefined>(undefined);

export function ProjectProvider({ children }: { children: React.ReactNode }) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [currentProject, setCurrentProject] = useState<Project | null>(null);
  const [loading, setLoading] = useState(false);
  const [lastLoadTime, setLastLoadTime] = useState(0);
  const [hasInitialized, setHasInitialized] = useState(false);
  const loadingRef = useRef(false);
  const projectLoadingRef = useRef<string | null>(null);
  const { token } = useAuth();
  // Add WebSocket integration - now enabled with CORS fixed
  const { joinProject, leaveProject, onTaskCreated, onTaskMoved } = useSocket();

  // Join project room when viewing a project
  useEffect(() => {
    if (currentProject) {
      joinProject(currentProject.id);
    }
  }, [currentProject?.id, joinProject]);

  // `latestProjectIdRef` makes the most recently *requested* id win
  // regardless of which response resolves last - without it, whichever of
  // two in-flight loadProject calls (e.g. loadProjects' auto-select vs. an
  // explicit navigation into a different project) happened to resolve
  // second would silently overwrite currentProject with the wrong project,
  // leaving a caller's `projectId` prop permanently mismatched (stuck
  // "Loading project..." - reproduced by seeding demo users with 2+
  // projects, which single-project accounts never raced on).
  const latestProjectIdRef = useRef<string | null>(null);

  const loadProject = useCallback(async (id: string) => {
    if (!token) {
      return;
    }

    latestProjectIdRef.current = id;

    // Prevent duplicate calls for the same project
    if (projectLoadingRef.current === id) {
      return;
    }

    projectLoadingRef.current = id;
    setLoading(true);

    try {
      const response = await projectAPI.getProject(id);
      if (latestProjectIdRef.current === id) {
        setCurrentProject(response.project);
      }
    } catch (error) {
      console.error('❌ Failed to load project:', error);
      // Don't set currentProject to null on error, keep existing state
    } finally {
      if (projectLoadingRef.current === id) projectLoadingRef.current = null;
      if (latestProjectIdRef.current === id) setLoading(false);
    }
  }, [token]);

  const loadProjects = useCallback(async () => {
    const now = Date.now();
    // Prevent multiple simultaneous calls and add 1 second debounce
    if (!token || loadingRef.current || (now - lastLoadTime < 1000)) return;

    loadingRef.current = true;
    setLoading(true);
    setLastLoadTime(now);
    try {
      const response = await projectAPI.getProjects();
      setProjects(response.projects || []);
      setHasInitialized(true);

      // Auto-select first project if nothing has ever been requested yet.
      // Checks the ref, not the `currentProject` state this closure
      // captured at creation time - that state can still read null here
      // even after an explicit loadProject(id) already started (and this
      // call's own getProjects() was simply slower to resolve), which
      // would otherwise let this stale check clobber a real selection.
      if ((response.projects || []).length > 0 && latestProjectIdRef.current === null) {
        const firstProject = (response.projects || [])[0];
        setCurrentProject(firstProject);
        loadProject(firstProject.id);
      }
    } catch (error) {
      console.error('Failed to load projects:', error);
    } finally {
      loadingRef.current = false;
      setLoading(false);
    }
  }, [token, loadProject]);

  const createProject = useCallback(async (data: CreateProjectData) => {
    if (!token) return;
    
    try {
      const response = await projectAPI.createProject(data);
      await loadProjects(); // Refresh project list
      return response.project;
    } catch (error) {
      console.error('Failed to create project:', error);
      throw error;
    }
  }, [token, loadProjects]);

  const createTask = useCallback(async (data: CreateTaskData) => {
    if (!token) {
      console.error('❌ No token available for task creation');
      throw new Error('Authentication required');
    }
    
    try {
      const response = await taskAPI.createTask(data as any);

      // Refresh current project to show new task
      if (currentProject && currentProject.id === data.projectId) {
        await loadProject(currentProject.id);
      }
      return response.task;
    } catch (error: any) {
      console.error('❌ ProjectContext: Failed to create task:', error);
      console.error('❌ ProjectContext: Error details:', error.message, error.status, error.body);
      throw error;
    }
  }, [token, currentProject, loadProject]);

  // Load projects when user logs in - only once per token
  useEffect(() => {
    if (token && !hasInitialized && !loading) {
      loadProjects();
    }
  }, [token, hasInitialized, loading, loadProjects]); // Only load if not initialized

  // Listen for real-time task updates - now enabled
  useEffect(() => {
    if (!currentProject) return;

    const unsubscribeTaskCreated = onTaskCreated((data) => {
      if (currentProject && currentProject.id === data.task.projectId) {
        loadProject(currentProject.id);
      }
    });

    const unsubscribeTaskMoved = onTaskMoved((data) => {
      if (currentProject && currentProject.id === data.task.projectId) {
        loadProject(currentProject.id);
      }
    });

    return () => {
      unsubscribeTaskCreated();
      unsubscribeTaskMoved();
    };
  }, [currentProject?.id, onTaskCreated, onTaskMoved, loadProject]);

  return (
    <ProjectContext.Provider value={{
      projects,
      currentProject,
      loading,
      loadProjects,
      loadProject,
      createProject,
      createTask
    }}>
      {children}
    </ProjectContext.Provider>
  );
}

export function useProjects() {
  const context = useContext(ProjectContext);
  if (context === undefined) {
    throw new Error('useProjects must be used within a ProjectProvider');
  }
  return context;
}
