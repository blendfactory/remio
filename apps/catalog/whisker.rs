fn main() {
    whisker_cng::run(|app| {
        app.project_plugin::<whisker_asset::WhiskerAsset>(|c| {
            c.dir("assets");
        });
        app.name("RemioPreview")
            .bundle_id("dev.remio.preview")
            .background("#FBF8F1")
            .version("0.1.0")
            .build_number(1);

        app.android(|a| {
            a.package("dev.remio.preview")
                .application_id("dev.remio.preview")
                .launcher_activity(".MainActivity")
                .min_sdk(37)
                .target_sdk(37);
        });

        app.ios(|i| {
            i.bundle_id("dev.remio.preview")
                .scheme("RemioPreview")
                .deployment_target("27.3.1");
        });
    });
}
