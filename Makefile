PLUGIN_DIR  := com.rje.homekit.sdPlugin
PLUGIN_NAME := $(PLUGIN_DIR)
INSTALL_DIR := $(HOME)/Library/Application\ Support/HotSpot/StreamDock/plugins
DIST_DIR    := dist

.PHONY: install deploy clean reinstall bundle package icons package-install package-uninstall logs

# ── Development ───────────────────────────────────────────────────────────────

# Install npm dependencies via Docker (for local dev/testing)
install:
	docker run --rm \
		-v "$(CURDIR)/$(PLUGIN_DIR)/plugin:/work" \
		-w /work \
		node:20-alpine \
		npm install --production

# Copy plugin bundle to StreamDock plugins folder (with node_modules)
deploy: install
	rm -rf $(INSTALL_DIR)/$(PLUGIN_NAME)
	cp -r $(PLUGIN_DIR) $(INSTALL_DIR)/$(PLUGIN_NAME)
	@echo "Deployed to $(INSTALL_DIR)/$(PLUGIN_NAME)"

clean:
	rm -rf $(PLUGIN_DIR)/plugin/node_modules
	rm -rf $(PLUGIN_DIR)/plugin/ncc_out
	rm -rf $(PLUGIN_DIR)/plugin/log
	rm -rf $(DIST_DIR)

reinstall: clean install

# Tail today's plugin log (installed copy)
logs:
	@tail -f $(INSTALL_DIR)/$(PLUGIN_NAME)/plugin/log/$$(date '+%Y.%-m.%-d').log 2>/dev/null \
		|| echo "No log file yet for today — has the plugin run?"

# ── Distribution ──────────────────────────────────────────────────────────────

# Bundle all JS + node_modules into a single index.js via ncc
bundle:
	docker run --rm \
		-v "$(CURDIR)/$(PLUGIN_DIR)/plugin:/work" \
		-w /work \
		node:20-alpine \
		sh -c "npm install && npx @vercel/ncc build index.js -m -o ncc_out"
	@echo "Bundle: $(PLUGIN_DIR)/plugin/ncc_out/index.js"

# Generate all icons (72px + 144px @2x) — pure Node.js, no extra dependencies
icons:
	docker run --rm \
		-v "$(CURDIR):/work" \
		-w /work \
		node:20-alpine \
		node scripts/generate-icons.js

# Install the built package zip into StreamDock (unzips dist/ → plugins folder)
package-install: package
	rm -rf $(INSTALL_DIR)/$(PLUGIN_NAME)
	unzip -q $(DIST_DIR)/$(PLUGIN_NAME).zip -d $(INSTALL_DIR)
	@echo "Installed $(PLUGIN_NAME) from package"

# Remove the plugin from StreamDock (works for both dev and package installs)
package-uninstall:
	rm -rf $(INSTALL_DIR)/$(PLUGIN_NAME)
	@echo "Uninstalled $(PLUGIN_NAME)"

# Build a distributable zip: bundled JS only, no node_modules
package: icons bundle
	mkdir -p $(DIST_DIR)
	rm -rf $(DIST_DIR)/$(PLUGIN_NAME)
	cp -r $(PLUGIN_DIR) $(DIST_DIR)/$(PLUGIN_NAME)
	# Swap in the ncc bundle as the runtime index.js
	cp $(PLUGIN_DIR)/plugin/ncc_out/index.js $(DIST_DIR)/$(PLUGIN_NAME)/plugin/index.js
	# Strip dev artifacts from the package
	rm -rf $(DIST_DIR)/$(PLUGIN_NAME)/plugin/node_modules
	rm -rf $(DIST_DIR)/$(PLUGIN_NAME)/plugin/ncc_out
	rm -rf $(DIST_DIR)/$(PLUGIN_NAME)/plugin/log
	rm -f  $(DIST_DIR)/$(PLUGIN_NAME)/plugin/package-lock.json
	# Create the zip
	cd $(DIST_DIR) && zip -r $(PLUGIN_NAME).zip $(PLUGIN_NAME)
	rm -rf $(DIST_DIR)/$(PLUGIN_NAME)
	@echo "Package ready: $(DIST_DIR)/$(PLUGIN_NAME).zip"
