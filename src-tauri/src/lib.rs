#[cfg(target_os = "macos")]
mod app_nap;
pub mod commands;
pub mod db;
mod launch;
mod tray;
mod vibrancy;

use tray::tray_refresh_agents;

pub use launch::parse_launch_path_arg;

use tauri::Manager;

use commands::http::HttpStreamRegistry;
use commands::{
    append_chat_line, append_temp_log, codegraph_cli, codegraph_store_stat, config_exists,
    create_chat, delete_chat, delete_graph, delete_secret, editor_load_view_state,
    editor_save_view_state, file_checkpoint_capture, file_checkpoint_load, file_checkpoint_restore,
    fork_chat, fs_apply_patch_command, fs_copy_command, fs_delete_command, fs_edit_file_command,
    fs_list_dir_command, fs_list_dir_tree_command, fs_mkdir_command, fs_move_command,
    fs_read_file_command, fs_rename_command, fs_stage_preview_command, fs_stat_command,
    fs_write_file_command, get_active_project, get_default_workspace_root, get_env_vars,
    get_secret, get_user_vixl_dir, get_vixl_dir, git_branch_create, git_checkout_branch,
    git_commit, git_diff, git_list_branches, git_log, git_repo_info, git_show_file, git_status,
    git_worktree_add, git_worktree_list_command, git_worktree_remove_command, has_project_vixl,
    host_path_exists_command, http_proxy_request, http_proxy_stream, http_proxy_stream_cancel,
    is_home_workspace_root, list_chats, list_graphs, list_pinned_chats, list_project_files_command,
    list_vixl_files_command, lsp_catalog, lsp_ensure_server, lsp_install_server,
    lsp_prefetch_defaults, lsp_request, lsp_set_server_disabled, lsp_status, lsp_stop_server,
    lsp_uninstall_server, lsp_workspace_diagnostics, lsp_workspace_profile, mcp_call_tool,
    mcp_list_statuses, mcp_logout, mcp_refresh, mcp_start, mcp_status, mcp_stop,
    move_chat_to_workspace, oauth_begin_loopback, oauth_cancel_loopback, open_external_url,
    open_project_at_path, open_project_at_path_command, pin_chat, read_chat_image,
    read_chat_messages, read_chat_meta, read_chat_usage, read_clipboard_image_png, read_json_file,
    read_lsp_config, read_mcp_config, read_settings, registry_add_group, registry_add_project,
    registry_list_groups, registry_list_projects, registry_remove_group, registry_remove_project,
    registry_set_active_project, registry_update_group, registry_update_project_root,
    resolve_launch_path, reveal_in_folder, save_chat_image, set_mcp_server_enabled, set_secret,
    shell_kill_pty, shell_kill_tracked, shell_resize_pty, shell_spawn_pty, shell_spawn_tracked,
    shell_write_pty, ssh_answer_confirm, ssh_answer_secret, ssh_cancel_connect, ssh_cancel_prompt,
    ssh_close_channel, ssh_connect, ssh_delete_passphrase, ssh_delete_password, ssh_disconnect,
    ssh_exec, ssh_list_aliases, ssh_list_saved_identities, ssh_list_sessions, ssh_open_exec,
    ssh_open_local_forward, ssh_open_sftp, ssh_open_tty, ssh_preview, ssh_remove_vixl_host_key,
    ssh_save_passphrase, ssh_save_password, ssh_session_status, truncate_chat_log,
    unwatch_workspace, update_chat_meta, upsert_chat_line, watch_git_head, watch_vixl_paths,
    watch_workspace, watch_workspace_paths, web_fetch, workbench_load_session,
    workbench_replace_session, workspace_glob, workspace_grep, worktree_detect_parent,
    write_chat_usage, write_json_file, write_lsp_config, write_mcp_config, write_settings,
    write_temp_bytes, write_temp_handoff, write_text_file, GitHeadWatchState, OAuthLoopbackState,
    WatchState, WorkspaceWatchState,
};
use vibrancy::{clear_window_vibrancy, set_window_vibrancy};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    run_with_launch_path(None);
}

pub fn run_with_launch_path(launch_path: Option<String>) {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            launch::handle_second_instance(app, args)
        }))
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_clipboard_manager::init());

    #[cfg(debug_assertions)]
    let builder = builder.plugin(tauri_plugin_mcp_bridge::init());

    let builder = builder
        .manage(WatchState::new())
        .manage(GitHeadWatchState::new())
        .manage(WorkspaceWatchState::new())
        .manage(HttpStreamRegistry::default())
        .manage(OAuthLoopbackState::new())
        .setup(move |app| {
            let mut log_builder =
                tauri_plugin_log::Builder::default().level(log::LevelFilter::Info);
            if !cfg!(debug_assertions) {
                log_builder = log_builder
                    .targets([tauri_plugin_log::Target::new(
                        tauri_plugin_log::TargetKind::LogDir { file_name: None },
                    )])
                    .rotation_strategy(tauri_plugin_log::RotationStrategy::KeepOne)
                    .max_file_size(1024 * 1024);
            }
            app.handle().plugin(log_builder.build())?;

            let sqlite_path = commands::paths::user_vixl_sqlite_path(app.handle())?;
            let db = db::open_managed(&sqlite_path)?;
            {
                let conn = db.lock()?;
                if let Err(error) = commands::chat::import_jsonl_if_needed(app.handle(), &conn) {
                    log::error!("Failed to import chats into sqlite: {error}");
                }
            }
            app.manage(db);

            if let Some(path_arg) = launch_path.as_deref() {
                match resolve_launch_path(path_arg) {
                    Ok(path) => {
                        if let Err(error) = open_project_at_path(&app.handle(), path) {
                            log::error!("Failed to open CLI project: {error}");
                        }
                    }
                    Err(error) => log::error!("Invalid CLI path: {error}"),
                }
            }

            #[cfg(target_os = "macos")]
            {
                use tauri::Manager;
                if let Some(window) = app.get_webview_window("main") {
                    hide_macos_traffic_lights(&window);
                }
                app_nap::disable_app_nap();
            }

            tray::setup(app.handle())?;

            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if crate::commands::config::tray_background_enabled(window.app_handle()) {
                    api.prevent_close();
                    tray::handle_close_requested(window);
                }
            }
        });

    let builder = builder.invoke_handler(tauri::generate_handler![
        get_user_vixl_dir,
        get_default_workspace_root,
        has_project_vixl,
        is_home_workspace_root,
        read_settings,
        write_settings,
        read_mcp_config,
        write_mcp_config,
        set_mcp_server_enabled,
        read_json_file,
        write_json_file,
        config_exists,
        registry_list_projects,
        registry_add_project,
        registry_list_groups,
        registry_add_group,
        registry_update_group,
        registry_remove_group,
        open_project_at_path_command,
        registry_remove_project,
        registry_set_active_project,
        registry_update_project_root,
        get_active_project,
        get_secret,
        set_secret,
        delete_secret,
        http_proxy_request,
        http_proxy_stream,
        http_proxy_stream_cancel,
        web_fetch,
        read_clipboard_image_png,
        reveal_in_folder,
        git_repo_info,
        git_list_branches,
        git_checkout_branch,
        git_branch_create,
        git_commit,
        git_worktree_list_command,
        git_worktree_add,
        git_worktree_remove_command,
        worktree_detect_parent,
        get_vixl_dir,
        list_project_files_command,
        list_vixl_files_command,
        get_env_vars,
        mcp_start,
        mcp_stop,
        mcp_refresh,
        mcp_logout,
        mcp_list_statuses,
        mcp_status,
        open_external_url,
        oauth_begin_loopback,
        oauth_cancel_loopback,
        watch_vixl_paths,
        watch_git_head,
        watch_workspace,
        unwatch_workspace,
        watch_workspace_paths,
        create_chat,
        list_chats,
        read_chat_meta,
        read_chat_messages,
        append_chat_line,
        upsert_chat_line,
        truncate_chat_log,
        update_chat_meta,
        delete_chat,
        fork_chat,
        pin_chat,
        list_pinned_chats,
        read_chat_usage,
        write_chat_usage,
        move_chat_to_workspace,
        workbench_load_session,
        workbench_replace_session,
        editor_load_view_state,
        editor_save_view_state,
        file_checkpoint_capture,
        file_checkpoint_load,
        file_checkpoint_restore,
        save_chat_image,
        read_chat_image,
        mcp_call_tool,
        codegraph_cli,
        codegraph_store_stat,
        list_graphs,
        delete_graph,
        shell_spawn_pty,
        shell_write_pty,
        shell_resize_pty,
        shell_kill_pty,
        shell_spawn_tracked,
        shell_kill_tracked,
        fs_read_file_command,
        fs_write_file_command,
        write_temp_handoff,
        write_temp_bytes,
        append_temp_log,
        write_text_file,
        fs_edit_file_command,
        fs_apply_patch_command,
        fs_list_dir_command,
        fs_list_dir_tree_command,
        fs_stat_command,
        host_path_exists_command,
        fs_stage_preview_command,
        fs_rename_command,
        fs_delete_command,
        fs_copy_command,
        fs_move_command,
        fs_mkdir_command,
        workspace_grep,
        workspace_glob,
        git_status,
        git_diff,
        git_show_file,
        git_log,
        lsp_status,
        lsp_request,
        lsp_ensure_server,
        lsp_stop_server,
        lsp_prefetch_defaults,
        lsp_install_server,
        lsp_catalog,
        lsp_workspace_profile,
        lsp_workspace_diagnostics,
        lsp_uninstall_server,
        lsp_set_server_disabled,
        read_lsp_config,
        write_lsp_config,
        set_window_vibrancy,
        clear_window_vibrancy,
        ssh_list_aliases,
        ssh_preview,
        ssh_connect,
        ssh_disconnect,
        ssh_session_status,
        ssh_list_sessions,
        ssh_cancel_connect,
        ssh_open_exec,
        ssh_exec,
        ssh_open_sftp,
        ssh_open_tty,
        ssh_open_local_forward,
        ssh_close_channel,
        ssh_answer_confirm,
        ssh_answer_secret,
        ssh_cancel_prompt,
        ssh_remove_vixl_host_key,
        ssh_save_password,
        ssh_delete_password,
        ssh_save_passphrase,
        ssh_delete_passphrase,
        ssh_list_saved_identities,
        tray_refresh_agents,
    ]);

    let app = builder
        .build(tauri::generate_context!())
        .expect("error while building tauri application");
    app.run(|app_handle, event| {
        #[cfg(any(target_os = "macos", target_os = "ios"))]
        if let tauri::RunEvent::Opened { urls } = event {
            launch::handle_opened_urls(app_handle, urls);
        }
        #[cfg(not(any(target_os = "macos", target_os = "ios")))]
        {
            let _ = (app_handle, event);
        }
    });
}

#[cfg(target_os = "macos")]
fn hide_macos_traffic_lights(window: &tauri::WebviewWindow) {
    use objc2_app_kit::{NSWindow, NSWindowButton};

    let Ok(ns_window_ptr) = window.ns_window() else {
        return;
    };
    let ns_window: &NSWindow = unsafe { &*(ns_window_ptr as *const NSWindow) };

    for btn in [
        NSWindowButton::CloseButton,
        NSWindowButton::MiniaturizeButton,
        NSWindowButton::ZoomButton,
    ] {
        if let Some(button) = ns_window.standardWindowButton(btn) {
            button.setHidden(true);
        }
    }
}
