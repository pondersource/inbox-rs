<script lang="ts">
  import Widget from 'remotestorage-widget';
  import rs from '../../lib/rs';

  let { focus = false }: { focus?: boolean } = $props();

  /** The shared login widget: every storage backend, and disconnecting. */
  function mountWidget(element: HTMLElement) {
    const widget = new Widget(rs, {
      solidProviders: { allowAnyProvider: true },
      skipInitial: true,
      leaveOpen: true,
      modalBackdrop: false,
    });
    widget.attach(element);
    if (focus) widget.open();
    return { destroy: () => widget.destroy() };
  }
</script>

<div class="storage-widget" use:mountWidget></div>

<style>
  .storage-widget { min-width: min(280px, 100%); }
  .storage-widget :global(.rs-widget) { position: relative; top: auto; right: auto; margin: 0; line-height: normal; }
  /* The widget's connected row has a fixed height; our font size makes its buttons a little taller. */
  .storage-widget :global(.rs-box-connected .rs-button-small) { padding-block: 0.5em; }
</style>
