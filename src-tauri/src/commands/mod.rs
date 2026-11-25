pub mod chat;
pub mod clipboard;
pub mod codegraph;
pub mod config;
pub mod file_checkpoint;
pub mod fs;
pub mod git;
#[path = "git-binary.rs"]
pub mod git_binary;
pub mod git_head_watch;
pub mod http;
pub mod keychain;
pub mod lsp;
pub mod lsp_install;
pub mod lsp_registry;
pub mod mcp;
pub mod oauth;
pub mod paths;
pub mod registry;
#[cfg(target_os = "macos")]
pub mod sandbox;
mod sandbox_protect;
pub mod search;
pub mod shell;
mod skip_dirs;
pub mod ssh;
pub mod watch;
pub mod web_fetch;
pub mod workbench;
pub mod workspace_watch;
pub mod worktree;
pub use chat::{
    append_chat_line, create_chat, delete_chat, fork_chat, list_chats, list_pinned_chats,
    move_chat_to_workspace, pin_chat, read_chat_image, read_chat_messages, read_chat_meta,
    read_chat_usage, save_chat_image, truncate_chat_log, update_chat_meta, upsert_chat_line,
    write_chat_usage,
};
pub use clipboard::read_clipboard_image_png;
pub use codegraph::{codegraph_cli, codegraph_store_stat, delete_graph, list_graphs};
pub use config::{
    config_exists, read_json_file, read_lsp_config, read_mcp_config, read_settings,
    set_mcp_server_enabled, write_json_file, write_lsp_config, write_mcp_config, write_settings,
};
pub use file_checkpoint::{file_checkpoint_capture, file_checkpoint_load, file_checkpoint_restore};
pub use fs::{
    append_temp_log, fs_apply_patch, fs_apply_patch_command, fs_copy, fs_copy_command, fs_delete,
    fs_delete_command, fs_edit_file, fs_edit_file_command, fs_list_dir, fs_list_dir_command,
    fs_list_dir_tree, fs_list_dir_tree_command, fs_mkdir, fs_mkdir_command, fs_move,
    fs_move_command, fs_read_file, fs_read_file_command, fs_rename, fs_rename_command,
    fs_stage_preview, fs_stage_preview_command, fs_stat, fs_stat_command, fs_write_file,
    fs_write_file_command, write_temp_bytes, write_temp_handoff, write_text_file,
};
pub use fs::{host_path_exists, host_path_exists_command};
pub use git::{
    git_branch_create, git_checkout_branch, git_commit, git_diff, git_list_branches, git_log,
    git_repo_info, git_show_file, git_status,
};
pub use git_head_watch::{watch_git_head, GitHeadWatchState};
pub use http::{http_proxy_request, http_proxy_stream, http_proxy_stream_cancel};
pub use keychain::{delete_secret, get_secret, set_secret};
pub use lsp::{
    lsp_catalog, lsp_ensure_server, lsp_request, lsp_set_server_disabled, lsp_status,
    lsp_stop_server, lsp_uninstall_server, lsp_workspace_diagnostics, lsp_workspace_profile,
};
pub use lsp_install::{lsp_install_server, lsp_prefetch_defaults};
pub use mcp::{
    get_env_vars, mcp_call_tool, mcp_list_statuses, mcp_logout, mcp_refresh, mcp_start, mcp_status,
    mcp_stop,
};
pub use oauth::{
    oauth_begin_loopback, oauth_cancel_loopback, open_external_url, OAuthLoopbackState,
};
pub use paths::{
    get_default_workspace_root, get_user_vixl_dir, get_vixl_dir, has_project_vixl,
    is_home_workspace_root, list_project_files, list_project_files_command, list_vixl_files,
    list_vixl_files_command,
};
pub use registry::{
    get_active_project, open_project_at_path, open_project_at_path_command, registry_add_group,
    registry_add_project, registry_list_groups, registry_list_projects, registry_remove_group,
    registry_remove_project, registry_set_active_project, registry_update_group,
    registry_update_project_root, resolve_launch_path,
};
pub use search::{workspace_glob, workspace_grep};
pub use shell::{
    reveal_in_folder, shell_kill_pty, shell_kill_tracked, shell_resize_pty, shell_spawn_pty,
    shell_spawn_tracked, shell_write_pty,
};
pub use ssh::{
    ssh_answer_confirm, ssh_answer_secret, ssh_cancel_connect, ssh_cancel_prompt,
    ssh_close_channel, ssh_connect, ssh_delete_passphrase, ssh_delete_password, ssh_disconnect,
    ssh_exec, ssh_list_aliases, ssh_list_saved_identities, ssh_list_sessions, ssh_open_exec,
    ssh_open_local_forward, ssh_open_sftp, ssh_open_tty, ssh_preview, ssh_remove_vixl_host_key,
    ssh_save_passphrase, ssh_save_password, ssh_session_status,
};
pub use watch::{watch_vixl_paths, WatchState};
pub use web_fetch::web_fetch;
pub use workbench::{
    editor_load_view_state, editor_save_view_state, workbench_load_session,
    workbench_replace_session,
};
pub use workspace_watch::{
    unwatch_workspace, watch_workspace, watch_workspace_paths, WorkspaceWatchState,
};
pub use worktree::{
    git_worktree_add, git_worktree_list, git_worktree_list_command, git_worktree_remove,
    git_worktree_remove_command, worktree_detect_parent,
};
