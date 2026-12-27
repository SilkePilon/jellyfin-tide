using System.Text.RegularExpressions;
using Jellyfin.Plugin.Tide.Injection;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Net.Http.Headers;

namespace Jellyfin.Plugin.Tide.Api;

[ApiController]
[Route("Tide")]
[AllowAnonymous]
public partial class AssetController : ControllerBase
{
    private static readonly Dictionary<string, string> Types = new(StringComparer.OrdinalIgnoreCase)
    {
        [".js"] = "application/javascript",
        [".css"] = "text/css",
        [".woff2"] = "font/woff2",
        [".woff"] = "font/woff",
        [".svg"] = "image/svg+xml",
        [".png"] = "image/png",
    };

    [HttpGet("client.js")]
    public IActionResult Js() => Serve("client.js");

    [HttpGet("client.css")]
    public IActionResult Css() => Serve("client.css");

    [HttpGet("assets/{**path}")]
    public IActionResult Asset(string path) => SafePath().IsMatch(path) ? Serve("assets/" + path) : NotFound();

    private IActionResult Serve(string relative)
    {
        var stream = WebAssets.Open(relative);
        if (stream is null)
        {
            return NotFound();
        }

        // assets/ carry a content hash in their name, client.js/.css in the ?v= that index.html asks for. Those URLs
        // never change content: cache them for good. Any other ?v= (an index.html cached before an update) must revalidate.
        var hashed = relative.StartsWith("assets/", StringComparison.Ordinal) || Request.Query["v"] == WebAssets.Version;
        Response.Headers.CacheControl = CacheControlFor(hashed);
        var type = Types.GetValueOrDefault(Path.GetExtension(relative), "application/octet-stream");
        return File(stream, type, lastModified: null, entityTag: new EntityTagHeaderValue($"\"{WebAssets.Hash}\""));
    }

    internal static string CacheControlFor(bool hashed) => hashed ? "public, max-age=31536000, immutable" : "no-cache";

    [GeneratedRegex(@"^[A-Za-z0-9._-]+(/[A-Za-z0-9._-]+)*$")]
    private static partial Regex SafePath();
}
